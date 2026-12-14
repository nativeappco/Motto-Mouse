// The activity log: one row per thing someone does in Mouse (activity_log table, Netlify Database).
// Logging never breaks the action it records: a failed write is reported in the function log and dropped.

import { getDatabase } from "@netlify/database";

// Areas, in the order the Activity page's filter lists them.
export const AREAS = {
  account: "Sign-ins",
  users: "Users",
  lookup: "Lookup",
  stock: "Stock",
  shopify: "Shopify",
  mapping: "Field mapping",
  backfill: "Bulk jobs",
  settings: "Settings",
  roadmap: "Roadmap",
};

let db;
const pool = () => (db ??= getDatabase()).pool;

const clip = (s, n) => String(s ?? "").slice(0, n);

/**
 * Records an action. `who` is a session ({ id, email, name }) or an Identity user from an event.
 * `summary` is the sentence the Activity page shows, e.g. "Saved 24 mappings".
 */
export async function logActivity(who, { area, action, summary, subject = "", details = {} }) {
  try {
    await pool().query(
      `INSERT INTO activity_log (user_id, user_email, user_name, area, action, subject, summary, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        who?.id ?? null,
        clip(who?.email ?? "unknown", 320),
        clip(who?.name ?? "", 200),
        area,
        clip(action, 60),
        clip(subject, 200),
        clip(summary, 500),
        JSON.stringify(details ?? {}),
      ]
    );
  } catch (err) {
    console.error(`[activity] couldn't record "${summary}"`, err.message);
  }
}

/** Newest first. `before` is the id of the last row already shown, for "Load more". */
export async function listActivity({ before = null, user = "", area = "", limit = 100 } = {}) {
  const where = [];
  const values = [];
  if (before) where.push(`id < $${values.push(before)}`);
  if (user) where.push(`user_email = $${values.push(user)}`);
  if (area) where.push(`area = $${values.push(area)}`);
  values.push(Math.min(Math.max(limit, 1), 200) + 1);
  const { rows } = await pool().query(
    `SELECT id, at, user_email, user_name, area, action, subject, summary, details FROM activity_log
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY id DESC LIMIT $${values.length}`,
    values
  );
  const more = rows.length === values.at(-1);
  return { rows: more ? rows.slice(0, -1) : rows, more };
}

/** Everyone who appears in the log, for the person filter. */
export async function activityPeople() {
  const { rows } = await pool().query(
    `SELECT user_email AS email, (array_agg(user_name ORDER BY at DESC))[1] AS name
     FROM activity_log GROUP BY user_email ORDER BY 2, 1`
  );
  return rows;
}
