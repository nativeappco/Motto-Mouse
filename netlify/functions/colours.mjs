import { getSession, json } from "../lib/auth.mjs";
import { filterColours, filterLabel } from "../lib/colours.mjs";

// The filter colours a Rex colour name gets: GET /api/colours?q=CHOC/PINK
export default async (req) => {
  if (!(await getSession(req))) return json({ error: "Not signed in" }, 401);
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (!q) return json({ error: "Enter a colour name" }, 400);
  const { colours, how } = filterColours(q);
  return json({ name: q, colours: colours.map((handle) => ({ handle, label: filterLabel(handle) })), how });
};

export const config = { path: "/api/colours" };
