// The Roadmap page.
//   GET    /api/roadmap            everything the page needs: areas, phases, statuses, items, and whether you can edit
//   POST   /api/roadmap            add an item { title, phase, ... }
//   PATCH  /api/roadmap/:id        change any of title, area, phase, status, owner, urgent, notes, links, source
//   POST   /api/roadmap/:id/move   { phase, before } drop an item into a column, before another item or last
//   DELETE /api/roadmap/:id
//   GET    /api/roadmap/:id/comments        the item's discussion, oldest first
//   POST   /api/roadmap/:id/comments        { body } add a comment
//   DELETE /api/roadmap/:id/comments/:cid
// Anyone signed in can read and comment, and delete their own comments. Every other write needs an admin.

import { logActivity } from "../lib/activity.mjs";
import { canEditRoadmap, getSession, json } from "../lib/auth.mjs";
import { AREAS, PHASES, STATUSES } from "../lib/roadmap-config.mjs";
import {
  ForbiddenError,
  InputError,
  NotFoundError,
  addComment,
  cleanComment,
  cleanFields,
  createItem,
  deleteComment,
  deleteItem,
  listComments,
  listItems,
  moveItem,
  updateItem,
} from "../lib/roadmap.mjs";

export default async (req, context) => {
  const session = await getSession(req);
  if (!session) return json({ error: "Not signed in" }, 401);
  const canEdit = canEditRoadmap(session);
  const id = context.params?.id;
  const path = new URL(req.url).pathname;
  const isMove = path.endsWith("/move");
  const isComments = /\/comments(\/[^/]+)?$/.test(path);

  try {
    if (id && isComments) return await comments(req, session, id, context.params?.cid);

    if (req.method === "GET" && !id) {
      return json({ areas: AREAS, phases: PHASES, statuses: STATUSES, items: await listItems(), canEdit });
    }
    if (!["POST", "PATCH", "DELETE"].includes(req.method)) return json({ error: "Method not allowed" }, 405);
    if (!canEdit) return json({ error: "Only admins can change the roadmap" }, 403);

    const body = req.method === "DELETE" ? {} : await req.json().catch(() => null);
    if (body === null) return json({ error: "Invalid request" }, 400);

    if (req.method === "POST" && !id) {
      const item = await createItem(cleanFields(body, { creating: true }));
      await logActivity(session, { area: "roadmap", action: "add", subject: item.id, summary: `Added "${item.title}" to ${phaseLabel(item.phase)}` });
      return json({ item }, 201);
    }
    if (!id) return json({ error: "Not found" }, 404);

    if (req.method === "POST" && isMove) {
      const before = typeof body.before === "string" && body.before ? body.before : null;
      const { title, column } = await moveItem(id, body.phase, before);
      await logActivity(session, { area: "roadmap", action: "move", subject: id, summary: `Moved "${title}" in ${phaseLabel(body.phase)}`, details: { phase: body.phase, before } });
      return json({ column });
    }
    if (req.method === "PATCH") {
      const fields = cleanFields(body);
      const item = await updateItem(id, fields);
      await logActivity(session, { area: "roadmap", action: "change", subject: id, summary: changeSummary(item, fields), details: fields });
      return json({ item });
    }
    if (req.method === "DELETE") {
      const gone = await deleteItem(id);
      await logActivity(session, { area: "roadmap", action: "delete", subject: id, summary: `Deleted "${gone.title}"` });
      return json({ ok: true });
    }
    return json({ error: "Not found" }, 404);
  } catch (err) {
    if (err instanceof InputError) return json({ error: err.message }, 400);
    if (err instanceof NotFoundError) return json({ error: err.message }, 404);
    if (err instanceof ForbiddenError) return json({ error: err.message }, 403);
    console.error("[roadmap] error", err);
    if (err?.name === "MissingDatabaseConnectionError" || err?.code === "42P01") {
      return json({ error: "The roadmap database isn't set up on this deploy yet." }, 503);
    }
    return json({ error: "Couldn't reach the roadmap database. Check the function logs for details." }, 502);
  }
};

async function comments(req, session, id, cid) {
  if (req.method === "GET" && !cid) return json({ comments: await listComments(id) });
  if (req.method === "POST" && !cid) {
    const body = await req.json().catch(() => null);
    const { comment, title } = await addComment(id, session, cleanComment(body));
    await logActivity(session, { area: "roadmap", action: "comment", subject: id, summary: `Commented on "${title}"`, details: { comment: comment.id } });
    return json({ comment }, 201);
  }
  if (req.method === "DELETE" && cid) {
    const gone = await deleteComment(id, cid, session, canEditRoadmap(session));
    await logActivity(session, { area: "roadmap", action: "delete-comment", subject: id, summary: `Deleted a comment on "${gone.title}"${gone.user_email === session.email ? "" : ` by ${gone.user_email}`}` });
    return json({ ok: true });
  }
  return json({ error: "Method not allowed" }, 405);
}

const phaseLabel = (key) => PHASES.find((p) => p.key === key)?.label ?? key;
const statusLabel = (key) => STATUSES.find((s) => s.key === key)?.label ?? key;
const FIELD_NAMES = { title: "title", area: "area", phase: "phase", owner: "owner", urgent: "urgent", notes: "notes", links: "links", source: "source" };

// "Set "Saved size" to Done", "Moved "Search" to Next Month", or "Changed notes on "Search"".
function changeSummary(item, fields) {
  const keys = Object.keys(fields);
  if (keys.length === 1 && keys[0] === "status") return `Set "${item.title}" to ${statusLabel(item.status)}`;
  if (keys.length === 1 && keys[0] === "phase") return `Moved "${item.title}" to ${phaseLabel(item.phase)}`;
  if (keys.length === 1 && keys[0] === "urgent") return `Marked "${item.title}" ${item.urgent ? "urgent" : "not urgent"}`;
  if (keys.length === 1 && keys[0] === "title") return `Renamed an item to "${item.title}"`;
  return `Changed ${keys.map((k) => FIELD_NAMES[k] ?? k).join(", ")} on "${item.title}"`;
}

export const config = { path: ["/api/roadmap", "/api/roadmap/:id", "/api/roadmap/:id/move", "/api/roadmap/:id/comments", "/api/roadmap/:id/comments/:cid"] };
