// The Roadmap page.
//   GET    /api/roadmap            everything the page needs: areas, phases, statuses, items, and whether you can edit
//   POST   /api/roadmap            add an item { title, phase, ... }
//   PATCH  /api/roadmap/:id        change any of title, area, phase, status, owner, urgent, notes, links, source
//   POST   /api/roadmap/:id/move   { phase, before } drop an item into a column, before another item or last
//   DELETE /api/roadmap/:id
// Anyone signed in can read. Writes need a login listed in ROADMAP_EDITORS.

import { canEditRoadmap, getSession, json } from "../lib/auth.mjs";
import { AREAS, PHASES, STATUSES } from "../lib/roadmap-config.mjs";
import {
  InputError,
  NotFoundError,
  cleanFields,
  createItem,
  deleteItem,
  listItems,
  moveItem,
  updateItem,
} from "../lib/roadmap.mjs";

export default async (req, context) => {
  const session = getSession(req);
  if (!session) return json({ error: "Not signed in" }, 401);
  const canEdit = canEditRoadmap(session);
  const id = context.params?.id;
  const isMove = new URL(req.url).pathname.endsWith("/move");

  try {
    if (req.method === "GET" && !id) {
      return json({ areas: AREAS, phases: PHASES, statuses: STATUSES, items: await listItems(), canEdit });
    }
    if (!["POST", "PATCH", "DELETE"].includes(req.method)) return json({ error: "Method not allowed" }, 405);
    if (!canEdit) return json({ error: "Only roadmap editors can change the roadmap" }, 403);

    const body = req.method === "DELETE" ? {} : await req.json().catch(() => null);
    if (body === null) return json({ error: "Invalid request" }, 400);

    if (req.method === "POST" && !id) {
      const item = await createItem(cleanFields(body, { creating: true }));
      console.log(`[roadmap] ${session.u} added ${item.id}`);
      return json({ item }, 201);
    }
    if (!id) return json({ error: "Not found" }, 404);

    if (req.method === "POST" && isMove) {
      const before = typeof body.before === "string" && body.before ? body.before : null;
      const column = await moveItem(id, body.phase, before);
      console.log(`[roadmap] ${session.u} moved ${id} to ${body.phase}`);
      return json({ column });
    }
    if (req.method === "PATCH") {
      const item = await updateItem(id, cleanFields(body));
      console.log(`[roadmap] ${session.u} changed ${Object.keys(body).join(", ")} on ${id}`);
      return json({ item });
    }
    if (req.method === "DELETE") {
      await deleteItem(id);
      console.log(`[roadmap] ${session.u} deleted ${id}`);
      return json({ ok: true });
    }
    return json({ error: "Not found" }, 404);
  } catch (err) {
    if (err instanceof InputError) return json({ error: err.message }, 400);
    if (err instanceof NotFoundError) return json({ error: err.message }, 404);
    console.error("[roadmap] error", err);
    if (err?.name === "MissingDatabaseConnectionError" || err?.code === "42P01") {
      return json({ error: "The roadmap database isn't set up on this deploy yet." }, 503);
    }
    return json({ error: "Couldn't reach the roadmap database. Check the function logs for details." }, 502);
  }
};

export const config = { path: ["/api/roadmap", "/api/roadmap/:id", "/api/roadmap/:id/move"] };
