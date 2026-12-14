// The Roadmap page's items, in the roadmap_items table (Netlify Database).
// The schema is in netlify/database/migrations; areas, phases and statuses are in roadmap-config.mjs.

import { getDatabase } from "@netlify/database";
import { AREAS, PHASES, STATUSES } from "./roadmap-config.mjs";

const PHASE_KEYS = PHASES.map((p) => p.key);
const STATUS_KEYS = STATUSES.map((s) => s.key);

const LIMITS = { title: 300, owner: 80, source: 200, notes: 20000, label: 200, url: 2000, links: 50, comment: 10000 };

// Fields a client may set. id, sort, shipped_at and updated_at are the server's (or the database's).
const EDITABLE = ["title", "area", "phase", "status", "owner", "urgent", "notes", "links", "source"];

export class InputError extends Error {}
export class NotFoundError extends Error {}
export class ForbiddenError extends Error {}

const text = (v, field, max) => {
  if (v == null) return "";
  if (typeof v !== "string") throw new InputError(`${field} must be text`);
  const s = v.replace(/\r\n?/g, "\n").trim();
  if (s.length > max) throw new InputError(`${field} is too long (${max} characters at most)`);
  return s;
};

function cleanUrl(raw) {
  const s = text(raw, "Link URL", LIMITS.url);
  let url;
  try {
    url = new URL(s);
  } catch {
    throw new InputError(`"${s.slice(0, 80)}" isn't a valid URL`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new InputError("Links must start with https:// or http://");
  return s;
}

// Checks and tidies the fields of a create or update. Throws InputError with a message fit to show.
export function cleanFields(body, { creating = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new InputError("Invalid request");
  const out = {};
  for (const key of Object.keys(body)) {
    if (!EDITABLE.includes(key)) throw new InputError(`${key} can't be changed`);
  }
  if ("title" in body || creating) {
    out.title = text(body.title, "Title", LIMITS.title);
    if (!out.title) throw new InputError("Title can't be empty");
  }
  if ("area" in body) {
    const area = text(body.area, "Area", 100);
    if (area && !AREAS.includes(area)) throw new InputError(`Unknown area: ${area}`);
    out.area = area || null;
  }
  if ("phase" in body || creating) {
    if (!PHASE_KEYS.includes(body.phase)) throw new InputError(`Unknown phase: ${body.phase}`);
    out.phase = body.phase;
  }
  if ("status" in body) {
    if (!STATUS_KEYS.includes(body.status)) throw new InputError(`Unknown status: ${body.status}`);
    out.status = body.status;
  }
  if ("owner" in body) out.owner = text(body.owner, "Owner", LIMITS.owner);
  if ("source" in body) out.source = text(body.source, "Source", LIMITS.source);
  if ("urgent" in body) {
    if (typeof body.urgent !== "boolean") throw new InputError("Urgent must be true or false");
    out.urgent = body.urgent;
  }
  if ("notes" in body) out.notes = text(body.notes, "Notes", LIMITS.notes);
  if ("links" in body) {
    if (!Array.isArray(body.links)) throw new InputError("Links must be a list");
    out.links = [];
    for (const l of body.links) {
      if (!l || typeof l !== "object") throw new InputError("Invalid link");
      const label = text(l.label, "Link label", LIMITS.label);
      const rawUrl = text(l.url, "Link URL", LIMITS.url);
      if (!label && !rawUrl) continue;
      if (!rawUrl) throw new InputError(`Link "${label}" needs a URL`);
      out.links.push({ label, url: cleanUrl(rawUrl) });
    }
    if (out.links.length > LIMITS.links) throw new InputError(`${LIMITS.links} links at most`);
  }
  return out;
}

// ---------- Database ----------

let db;
const pool = () => (db ??= getDatabase()).pool;

const COLUMNS = `id, title, area, phase, status, owner, urgent, notes, links, source, sort,
  to_char(shipped_at, 'YYYY-MM-DD') AS shipped_at, updated_at`;

const JSON_COLUMNS = new Set(["links"]);
const param = (key, value) => (JSON_COLUMNS.has(key) ? JSON.stringify(value) : value);

// Each item comes with how many comments it has (`comments`).
export async function listItems() {
  const { rows } = await pool().query(
    `SELECT ${COLUMNS}, (SELECT count(*) FROM roadmap_comments c WHERE c.item_id = roadmap_items.id)::int AS comments
     FROM roadmap_items ORDER BY phase, sort, id`
  );
  return rows;
}

// New items get the next m number and go to the bottom of their column.
export async function createItem(fields) {
  const f = { status: "todo", owner: "", urgent: false, notes: "", links: [], source: "", area: null, ...fields };
  // Two creates at once can pick the same id; the loser tries again.
  for (let attempt = 0; ; attempt++) {
    try {
      const { rows } = await pool().query(
        `INSERT INTO roadmap_items (id, title, area, phase, status, owner, urgent, notes, links, source, sort)
         SELECT 'm' || lpad((coalesce(max(substring(id FROM 2)::int), 0) + 1)::text, 2, '0'),
                $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9,
                (SELECT coalesce(max(sort), 0) + 1 FROM roadmap_items WHERE phase = $3)
         FROM roadmap_items WHERE id ~ '^m[0-9]+$'
         RETURNING ${COLUMNS}`,
        [f.title, f.area, f.phase, f.status, f.owner, f.urgent, f.notes, JSON.stringify(f.links), f.source]
      );
      return rows[0];
    } catch (err) {
      if (err.code !== "23505" || attempt >= 4) throw err;
    }
  }
}

export async function updateItem(id, fields) {
  const keys = Object.keys(fields).filter((k) => EDITABLE.includes(k));
  if (!keys.length) throw new InputError("Nothing to change");
  const values = [id];
  const sets = keys.map((k) => {
    values.push(param(k, fields[k]));
    return `${k} = $${values.length}${JSON_COLUMNS.has(k) ? "::jsonb" : ""}`;
  });
  // Moved to another column from the panel: it goes to the bottom there.
  if ("phase" in fields) {
    const p = keys.indexOf("phase") + 2;
    sets.push(`sort = CASE WHEN phase = $${p} THEN sort ELSE (SELECT coalesce(max(sort), 0) + 1 FROM roadmap_items WHERE phase = $${p}) END`);
  }
  sets.push("updated_at = now()");
  const { rows } = await pool().query(`UPDATE roadmap_items SET ${sets.join(", ")} WHERE id = $1 RETURNING ${COLUMNS}`, values);
  if (!rows[0]) throw new NotFoundError("That item no longer exists");
  return rows[0];
}

// Puts an item in a column before another item (or last when before is empty), and renumbers that column.
// Returns the item's title and the column's items as { id, phase, sort }.
export async function moveItem(id, phase, before) {
  if (!PHASE_KEYS.includes(phase)) throw new InputError(`Unknown phase: ${phase}`);
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const found = await client.query("SELECT id, title FROM roadmap_items WHERE id = $1 FOR UPDATE", [id]);
    if (!found.rows[0]) throw new NotFoundError("That item no longer exists");
    const { rows } = await client.query(
      "SELECT id FROM roadmap_items WHERE phase = $1 AND id <> $2 ORDER BY sort, id FOR UPDATE",
      [phase, id]
    );
    const ids = rows.map((r) => r.id);
    const at = before ? ids.indexOf(before) : -1;
    ids.splice(at === -1 ? ids.length : at, 0, id);
    // Only rows whose place actually changes count as edited.
    const result = await client.query(
      `UPDATE roadmap_items AS r
         SET phase = $1, sort = v.sort,
             updated_at = CASE WHEN r.sort IS DISTINCT FROM v.sort OR r.phase IS DISTINCT FROM $1 THEN now() ELSE r.updated_at END
       FROM unnest($2::text[], $3::int[]) AS v(id, sort)
       WHERE r.id = v.id
       RETURNING r.id, r.phase, r.sort`,
      [phase, ids, ids.map((_, i) => i + 1)]
    );
    await client.query("COMMIT");
    return { title: found.rows[0].title, column: result.rows.sort((a, b) => a.sort - b.sort) };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function deleteItem(id) {
  const { rows } = await pool().query("DELETE FROM roadmap_items WHERE id = $1 RETURNING id, title", [id]);
  if (!rows[0]) throw new NotFoundError("That item no longer exists");
  return rows[0];
}

// ---------- Comments ----------
// The discussion under an item. Anyone signed in can comment; the author or an admin can delete a comment.

const COMMENT_COLUMNS = "id::text AS id, item_id, at, user_email, user_name, body";

export function cleanComment(body) {
  if (!body || typeof body !== "object") throw new InputError("Invalid request");
  const out = text(body.body, "A comment", LIMITS.comment);
  if (!out) throw new InputError("Write something first");
  return out;
}

export async function listComments(itemId) {
  const { rows } = await pool().query(`SELECT ${COMMENT_COLUMNS} FROM roadmap_comments WHERE item_id = $1 ORDER BY at, id`, [itemId]);
  return rows;
}

/** Adds a comment. Returns it and its item's title. */
export async function addComment(itemId, who, body) {
  const { rows } = await pool().query(
    `WITH item AS (SELECT id, title FROM roadmap_items WHERE id = $1),
     added AS (
       INSERT INTO roadmap_comments (item_id, user_id, user_email, user_name, body)
       SELECT id, $2, $3, $4, $5 FROM item
       RETURNING ${COMMENT_COLUMNS}
     )
     SELECT added.*, item.title FROM added, item`,
    [itemId, who.id ?? null, who.email, who.name, body]
  );
  if (!rows[0]) throw new NotFoundError("That item no longer exists");
  const { title, ...comment } = rows[0];
  return { comment, title };
}

/** Deletes a comment if `who` wrote it or `isAdmin`. Returns the comment and its item's title. */
export async function deleteComment(itemId, commentId, who, isAdmin) {
  if (!/^[0-9]{1,18}$/.test(commentId ?? "")) throw new NotFoundError("That comment no longer exists");
  const { rows } = await pool().query(
    `SELECT c.user_email, i.title FROM roadmap_comments c JOIN roadmap_items i ON i.id = c.item_id WHERE c.id = $1 AND c.item_id = $2`,
    [commentId, itemId]
  );
  const found = rows[0];
  if (!found) throw new NotFoundError("That comment no longer exists");
  if (!isAdmin && found.user_email !== who.email) throw new ForbiddenError("You can only delete your own comments");
  await pool().query("DELETE FROM roadmap_comments WHERE id = $1", [commentId]);
  return found;
}
