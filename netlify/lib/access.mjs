// Who can use Mouse, and what each role can do. One place for the rules: the session check, the Identity
// event function and the Users page all read them.

/** Email domains that can sign up and sign in. */
export const ALLOWED_DOMAINS = ["motto.com.au", "nativeappco.com"];

/** Always admin, and can't be demoted or removed on the Users page (stops an admin lockout). */
export const ALWAYS_ADMIN = ["martin@nativeappco.com"];

export const ROLES = ["admin", "team"];
export const ROLE_LABELS = { admin: "Admin", team: "Team" };

export const normEmail = (email) => String(email ?? "").trim().toLowerCase();

export function isAllowedEmail(email) {
  const domain = normEmail(email).split("@")[1];
  return !!domain && ALLOWED_DOMAINS.includes(domain);
}

export const isProtectedAdmin = (email) => ALWAYS_ADMIN.includes(normEmail(email));

/** The role from Identity's app_metadata.roles. Anyone who isn't admin is team. */
export function roleFor(email, roles = []) {
  return (Array.isArray(roles) && roles.includes("admin")) || isProtectedAdmin(email) ? "admin" : "team";
}

/** The name to show: the one given at sign-up, or the part of the email before the @. */
export function displayName(email, meta) {
  const n = meta?.full_name ?? meta?.name;
  return typeof n === "string" && n.trim() ? n.trim() : normEmail(email).split("@")[0];
}

// What admins can do that team can't. Team has every page Mouse had before, so the Motto team keeps
// running lookups, mappings and backfills.
export const canEditRoadmap = (session) => session?.role === "admin";
export const canManageUsers = (session) => session?.role === "admin";
export const canSeeActivity = (session) => session?.role === "admin";
