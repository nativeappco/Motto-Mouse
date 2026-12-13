import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "mm_session";
const MAX_AGE_SECONDS = 60 * 60 * 12;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET is missing or too short");
  return s;
}

// Hash both sides first so the comparison is constant-time regardless of length.
function safeEqual(a, b) {
  const ha = createHash("sha256").update(String(a)).digest();
  const hb = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

// The shared login (APP_USERNAME / APP_PASSWORD), plus any named logins in APP_USERS:
// "name:password" pairs separated by commas or new lines, e.g. "martin:s3cret, lizzie:an0ther".
// A name can be an email. Passwords can't contain commas.
function accounts() {
  const list = [];
  if (process.env.APP_USERNAME && process.env.APP_PASSWORD) list.push([process.env.APP_USERNAME, process.env.APP_PASSWORD]);
  for (const entry of (process.env.APP_USERS ?? "").split(/[,\n]/)) {
    const i = entry.indexOf(":");
    const name = entry.slice(0, i).trim();
    const pass = entry.slice(i + 1).trim();
    if (i > 0 && name && pass) list.push([name, pass]);
  }
  return list;
}

// Returns the username that matched, or null.
export function checkCredentials(username, password) {
  const list = accounts();
  if (!list.length) throw new Error("APP_USERNAME / APP_PASSWORD are not configured");
  let match = null;
  // Check every account, and both parts of each, so timing doesn't reveal which one was wrong.
  for (const [u, p] of list) {
    const userOk = safeEqual(username ?? "", u);
    const passOk = safeEqual(password ?? "", p);
    if (userOk && passOk && !match) match = u;
  }
  return match;
}

// ROADMAP_EDITORS: login names (comma separated, any case) that can change the Roadmap. Everyone else reads.
export function canEditRoadmap(session) {
  if (!session?.u) return false;
  const editors = (process.env.ROADMAP_EDITORS ?? "").split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return editors.includes(String(session.u).toLowerCase());
}

function sign(payload) {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function createSessionCookie(req, username) {
  const payload = Buffer.from(
    JSON.stringify({ u: username, exp: Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS })
  ).toString("base64url");
  const token = `${payload}.${sign(payload)}`;
  return cookie(req, token, MAX_AGE_SECONDS);
}

export function clearSessionCookie(req) {
  return cookie(req, "", 0);
}

function cookie(req, value, maxAge) {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function getSession(req) {
  const header = req.headers.get("cookie") || "";
  const match = header.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  if (!match) return null;
  const [payload, sig] = match.slice(COOKIE.length + 1).split(".");
  if (!payload || !sig || !safeEqual(sig, sign(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

// The headers in netlify.toml only reach static files, so responses from functions say "noindex" themselves.
export const NO_INDEX = "noindex, nofollow, noarchive, nosnippet";

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": NO_INDEX, ...headers },
  });
}
