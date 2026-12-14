// The Users page: everyone with a Mouse account, through the Identity admin API. That API only works inside a
// Netlify Function, which is the only place that receives the Identity operator token.

import { admin } from "@netlify/identity";
import { ROLES, displayName, isProtectedAdmin, normEmail, roleFor } from "./access.mjs";

export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function toRow(u) {
  const email = normEmail(u.email);
  return {
    id: u.id,
    email,
    name: displayName(email, u.userMetadata),
    role: roleFor(email, u.roles ?? u.appMetadata?.roles),
    status: u.confirmedAt ? "active" : "unconfirmed",
    createdAt: u.createdAt ?? null,
    lastSignInAt: u.lastSignInAt ?? null,
    locked: isProtectedAdmin(email),
  };
}

export async function listUsers() {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const batch = await admin.listUsers({ page, perPage: 200 });
    all.push(...batch);
    if (batch.length < 200) break;
  }
  return all
    .filter((u) => u.email)
    .map(toRow)
    .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === "admin" ? -1 : 1));
}

async function target(id) {
  try {
    return toRow(await admin.getUser(id));
  } catch {
    throw new UserError("That user no longer exists", 404);
  }
}

/** Changes a user's role. Mouse reads it within a minute; it reaches their token at their next sign-in. */
export async function setRole(me, id, role) {
  if (!ROLES.includes(role)) throw new UserError("Choose a role");
  const user = await target(id);
  if (user.role === role) return { user, before: role };
  if (user.locked) throw new UserError(`${user.name} is always an admin`, 403);
  if (user.email === me.email) throw new UserError("You can't change your own role", 403);
  const updated = toRow(await admin.updateUser(id, { app_metadata: { roles: [role] } }));
  return { user: updated, before: user.role };
}

/** Deletes the account. Their session stops working within a minute. */
export async function removeUser(me, id) {
  const user = await target(id);
  if (user.locked) throw new UserError(`${user.name} can't be removed`, 403);
  if (user.email === me.email) throw new UserError("You can't remove yourself", 403);
  await admin.deleteUser(id);
  return user;
}
