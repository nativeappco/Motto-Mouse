// Who's signed in, for every function.
// People sign up and sign in with Netlify Identity in the browser (public/vendor/netlify-identity.js), which keeps
// the access token in the `nf_jwt` cookie and refreshes it. Here the token is checked by asking the site's own
// Identity endpoint for the user: that validates the signature and expiry and returns the current record, so a role
// change or a removal on the Users page applies within the 60-second cache below, not at the next token refresh.

import { canEditRoadmap, canManageUsers, canSeeActivity, displayName, isAllowedEmail, normEmail, roleFor } from "./access.mjs";

export { canEditRoadmap, canManageUsers, canSeeActivity };

const CACHE_MS = 60_000;
const cache = new Map(); // token -> { user: Session | null, until }

function readToken(req) {
  const auth = req.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  const m = (req.headers.get("cookie") ?? "").match(/(?:^|;\s*)nf_jwt=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

// A browser always sends Origin on a POST, PUT, PATCH or DELETE, so a request from another site shows itself here.
// Server-to-server calls (a job starting its background run) have no Origin and pass.
function crossSite(req) {
  if (req.method === "GET" || req.method === "HEAD") return false;
  const origin = req.headers.get("origin");
  return !!origin && origin !== new URL(req.url).origin;
}

const isLocalDev = () => process.env.NETLIFY_DEV === "true" || process.env.CONTEXT === "dev";

/**
 * The signed-in person, or null: { id, u, email, name, role }. `u` is the email, as the rest of Mouse records
 * who did something.
 */
export async function getSession(req) {
  if (crossSite(req)) return null;
  const token = readToken(req);

  // Identity doesn't run under `netlify dev`, so local development is signed in as a dev user
  // (admin, or team with DEV_ROLE=team).
  if (!token && isLocalDev()) {
    const role = process.env.DEV_ROLE === "team" ? "team" : "admin";
    return { id: "dev", u: "dev@nativeappco.com", email: "dev@nativeappco.com", name: "Dev", role };
  }
  if (!token) return null;

  const hit = cache.get(token);
  if (hit && hit.until > Date.now()) return hit.user;

  // Locally the site's Identity lives on the deployed URL.
  const reqOrigin = new URL(req.url).origin;
  const origin = /\/\/(localhost|127\.0\.0\.1)(:|$)/.test(reqOrigin) && process.env.URL ? process.env.URL : reqOrigin;
  let record = null;
  try {
    const res = await fetch(`${origin}/.netlify/identity/user`, { headers: { authorization: `Bearer ${token}` } });
    if (res.ok) record = await res.json();
  } catch {
    record = null;
  }
  // An unreachable Identity endpoint or an expired token: not signed in, and not cached, so the next try asks again.
  if (!record?.id || !record.email) return null;

  const email = normEmail(record.email);
  const user = isAllowedEmail(email)
    ? { id: record.id, u: email, email, name: displayName(email, record.user_metadata), role: roleFor(email, record.app_metadata?.roles) }
    : null;
  if (cache.size > 500) cache.clear();
  cache.set(token, { user, until: Date.now() + CACHE_MS });
  return user;
}

// The headers in netlify.toml only reach static files, so responses from functions say "noindex" themselves.
export const NO_INDEX = "noindex, nofollow, noarchive, nosnippet";

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": NO_INDEX, ...headers },
  });
}
