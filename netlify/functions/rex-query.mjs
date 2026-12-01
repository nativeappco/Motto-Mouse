// Rex explorer: run any read-only (GET) Retail Express endpoint from the Stock page and see the JSON.
//   GET /api/rex                              the endpoints that can be called, with their parameters
//   GET /api/rex?path=/products&query=plu=9166_8&page_size=5
import { getSession, json } from "../lib/auth.mjs";
import { MAX_PAGE_SIZE, REX_BASE, RexNotConfigured, rexGet } from "../lib/rex.mjs";
import { REX_ENDPOINTS, endpointFor } from "../lib/rex-endpoints.mjs";

export default async (req) => {
  const session = getSession(req);
  if (!session) return json({ error: "Not signed in" }, 401);
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const url = new URL(req.url);
  const path = (url.searchParams.get("path") || "").trim();
  if (!path) return json({ base: REX_BASE, endpoints: REX_ENDPOINTS });
  const endpoint = endpointFor(path);
  if (!endpoint) return json({ error: "That isn't one of the Rex GET endpoints. Pick one from the list." }, 400);

  // Parameters come as a query string (a=1&b=2), the way the Rex docs write them. Paging is set here so a
  // page can never be bigger than Rex allows.
  const params = [...new URLSearchParams(url.searchParams.get("query") || "")].filter(([k]) => k !== "page_size" && k !== "page_number");
  if (endpoint.params.includes("page_size")) {
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(url.searchParams.get("page_size")) || 25));
    const pageNumber = Math.max(1, Number(url.searchParams.get("page_number")) || 1);
    params.push(["page_size", String(pageSize)], ["page_number", String(pageNumber)]);
  }

  try {
    const started = Date.now();
    const data = await rexGet(path, params);
    console.log(`[rex] ${session.u} GET ${path} ${new URLSearchParams(params)} ${Date.now() - started}ms`);
    return json({ path, params: Object.fromEntries(params), ms: Date.now() - started, data });
  } catch (err) {
    if (err instanceof RexNotConfigured) return json({ error: err.message }, 503);
    console.error("[rex] error", err);
    return json({ error: err.message }, err.status === 400 || err.status === 404 ? err.status : 502);
  }
};

export const config = { path: "/api/rex" };
