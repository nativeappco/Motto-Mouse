import { logActivity } from "../lib/activity.mjs";
import { getSession, json } from "../lib/auth.mjs";
import { addColour, loadColourAdditions, removeColour, validateAddition } from "../lib/colour-additions.mjs";
import { colourSheet, filterColours, filterLabel, normalise } from "../lib/colours.mjs";

const withLabels = (colours) => colours.map((handle) => ({ handle, label: filterLabel(handle) }));

// Motto's colour sheet:
//   GET    /api/colours?q=CHOC/PINK   the filter colours a Rex colour name gets
//   GET    /api/colours?sheet         every name on the sheet, the client's and those added in Mouse
//   POST   /api/colours               { name, colours: [handles] } adds a name to the sheet
//   DELETE /api/colours?name=TOILET   takes an added name off again (the client's names stay)
export default async (req) => {
  const session = await getSession(req);
  if (!session) return json({ error: "Not signed in" }, 401);
  const params = new URL(req.url).searchParams;

  if (req.method === "GET") {
    const added = await loadColourAdditions();
    if (params.has("sheet")) {
      return json({ rows: colourSheet(added).map((r) => ({ ...r, colours: withLabels(r.colours) })) });
    }
    const q = (params.get("q") ?? "").trim().slice(0, 100);
    if (!q) return json({ error: "Enter a colour name" }, 400);
    const { colours, how } = filterColours(q, added);
    return json({ name: normalise(q), colours: withLabels(colours), how, added: added[normalise(q)] ?? null });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null);
    const result = validateAddition(body?.name, body?.colours);
    if (result.error) return json({ error: result.error }, 400);
    const who = session.name || session.email || session.u;
    const entry = await addColour(result.name, result.colours, who);
    const labels = result.colours.map(filterLabel).join(", ");
    console.log(`[colours] ${who} added ${result.name} → ${labels}`);
    await logActivity(session, { area: "mapping", action: "colour-add", subject: result.name, summary: `Added ${result.name} to the colour sheet as ${labels}` });
    return json({ name: result.name, colours: withLabels(result.colours), how: "added", added: entry });
  }

  if (req.method === "DELETE") {
    const name = normalise(params.get("name"));
    if (!name) return json({ error: "Enter a colour name" }, 400);
    if (!(await removeColour(name))) return json({ error: `${name} wasn't added in Mouse, so it can't be taken off here` }, 404);
    console.log(`[colours] ${session.name || session.email} removed ${name}`);
    await logActivity(session, { area: "mapping", action: "colour-remove", subject: name, summary: `Took ${name} off the colour sheet` });
    return json({ removed: name });
  }

  return json({ error: "Method not allowed" }, 405);
};

export const config = { path: "/api/colours" };
