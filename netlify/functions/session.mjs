import { ALLOWED_DOMAINS } from "../lib/access.mjs";
import { canEditRoadmap, canManageUsers, canSeeActivity, getSession, json } from "../lib/auth.mjs";

// Who's signed in and what they can do. Signed out, it says which email domains can sign up.
export default async (req) => {
  const session = await getSession(req);
  if (!session) return json({ authenticated: false, allowedDomains: ALLOWED_DOMAINS }, 401);
  return json({
    authenticated: true,
    user: { email: session.email, name: session.name, role: session.role },
    can: { editRoadmap: canEditRoadmap(session), manageUsers: canManageUsers(session), seeActivity: canSeeActivity(session) },
  });
};

export const config = { path: "/api/session" };
