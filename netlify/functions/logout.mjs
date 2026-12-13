import { logActivity } from "../lib/activity.mjs";
import { getSession, json } from "../lib/auth.mjs";

// Records the sign-out. The browser then ends the Identity session itself, which clears the cookies.
export default async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const session = await getSession(req);
  if (session) await logActivity(session, { area: "account", action: "sign-out", summary: "Signed out" });
  return json({ ok: true });
};

export const config = { path: "/api/logout" };
