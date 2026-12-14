import { logActivity } from "../lib/activity.mjs";
// Rex explorer: run any read-only (GET) Retail Express endpoint from the Stock page and see the JSON.
//   GET /api/rex                              the endpoints that can be called, with their parameters
//   GET /api/rex?path=/products&query=plu=9166_8&page_size=5
import { getSession, json } from "../lib/auth.mjs";
import { REX_BASE, RexNotConfigured } from "../lib/rex.mjs";
import { REX_ENDPOINTS } from "../lib/rex-endpoints.mjs";
import { RexQueryError, rexQuery } from "../lib/rex-query.mjs";

export default async (req) => {
  const session = await getSession(req);
  if (!session) return json({ error: "Not signed in" }, 401);
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const url = new URL(req.url);
  const path = (url.searchParams.get("path") || "").trim();
  if (!path) return json({ base: REX_BASE, endpoints: REX_ENDPOINTS });

  try {
    const result = await rexQuery({
      path,
      query: url.searchParams.get("query") || "",
      pageSize: url.searchParams.get("page_size"),
      pageNumber: url.searchParams.get("page_number"),
    });
    console.log(`[rex] ${session.u} GET ${path} ${new URLSearchParams(result.params)} ${result.ms}ms`);
    const query = String(new URLSearchParams(result.params));
    await logActivity(session, { area: "stock", action: "rex-query", subject: path, summary: `Ran a Rex query: ${path}${query ? `?${query}` : ""}` });
    return json(result);
  } catch (err) {
    if (err instanceof RexQueryError) return json({ error: err.message }, err.status);
    if (err instanceof RexNotConfigured) return json({ error: err.message }, 503);
    console.error("[rex] error", err);
    return json({ error: err.message }, err.status === 400 || err.status === 404 ? err.status : 502);
  }
};

export const config = { path: "/api/rex" };
