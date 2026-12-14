// Users page API (admins only).
//   GET    /api/users        everyone with an account
//   PATCH  /api/users/:id    { role: "admin" | "team" }
//   DELETE /api/users/:id    removes the account
import { ROLE_LABELS } from "../lib/access.mjs";
import { logActivity } from "../lib/activity.mjs";
import { canManageUsers, getSession, json } from "../lib/auth.mjs";
import { UserError, listUsers, removeUser, setRole } from "../lib/users.mjs";

export default async (req, context) => {
  const session = await getSession(req);
  if (!session) return json({ error: "Not signed in" }, 401);
  if (!canManageUsers(session)) return json({ error: "Only admins can manage users" }, 403);

  const id = context.params?.id;
  try {
    if (!id && req.method === "GET") return json({ users: await listUsers() });
    if (id && req.method === "PATCH") {
      const body = await req.json().catch(() => null);
      const { user, before } = await setRole(session, id, body?.role);
      if (before !== user.role) {
        await logActivity(session, {
          area: "users", action: "role", subject: user.email,
          summary: `Made ${user.name} ${ROLE_LABELS[user.role].toLowerCase()} (was ${ROLE_LABELS[before].toLowerCase()})`,
        });
      }
      return json({ user });
    }
    if (id && req.method === "DELETE") {
      const user = await removeUser(session, id);
      await logActivity(session, { area: "users", action: "remove", subject: user.email, summary: `Removed ${user.name} (${user.email})` });
      return json({ ok: true });
    }
    return json({ error: "Method not allowed" }, 405);
  } catch (err) {
    if (err instanceof UserError) return json({ error: err.message }, err.status);
    console.error("[users] error", err);
    return json({ error: "Couldn't reach Netlify Identity. Check the function logs for details." }, 502);
  }
};

export const config = { path: ["/api/users", "/api/users/:id"] };
