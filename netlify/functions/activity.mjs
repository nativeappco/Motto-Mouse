// Activity page API (admins only).
//   GET /api/activity?before=<id>&user=<email>&area=<area>   newest first, 100 at a time
import { AREAS, activityPeople, listActivity } from "../lib/activity.mjs";
import { canSeeActivity, getSession, json } from "../lib/auth.mjs";

export default async (req) => {
  const session = await getSession(req);
  if (!session) return json({ error: "Not signed in" }, 401);
  if (!canSeeActivity(session)) return json({ error: "Only admins can see the activity log" }, 403);
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const params = new URL(req.url).searchParams;
  const before = /^\d{1,18}$/.test(params.get("before") ?? "") ? params.get("before") : null;
  const area = Object.hasOwn(AREAS, params.get("area") ?? "") ? params.get("area") : "";
  const user = (params.get("user") ?? "").slice(0, 320);
  try {
    const [page, people] = await Promise.all([listActivity({ before, user, area }), before ? null : activityPeople()]);
    return json({ ...page, ...(people ? { people, areas: AREAS } : {}) });
  } catch (err) {
    console.error("[activity] error", err);
    if (err?.name === "MissingDatabaseConnectionError" || err?.code === "42P01") {
      return json({ error: "The activity log isn't set up on this deploy yet." }, 503);
    }
    return json({ error: "Couldn't read the activity log. Check the function logs for details." }, 502);
  }
};

export const config = { path: "/api/activity" };
