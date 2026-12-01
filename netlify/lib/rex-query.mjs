// Run any read-only (GET) Retail Express endpoint, the way the Rex docs write it: a path and a query string.
// Shared by the Rex explorer on the Stock page and the MCP server.
import { MAX_PAGE_SIZE, rexGet } from "./rex.mjs";
import { endpointFor } from "./rex-endpoints.mjs";

export class RexQueryError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// `query` is a query string (a=1&b=2) or an object. Paging is set here so a page can never be bigger than
// Rex allows, and is only added for endpoints that page.
export async function rexQuery({ path, query = "", pageSize, pageNumber }) {
  path = String(path || "").trim();
  if (!path) throw new RexQueryError("Give the endpoint path, such as /products.");
  const endpoint = endpointFor(path);
  if (!endpoint) throw new RexQueryError("That isn't one of the Rex GET endpoints. Pick one from the list.");

  const given = typeof query === "string" ? new URLSearchParams(query) : new URLSearchParams(Object.entries(query ?? {}).map(([k, v]) => [k, String(v)]));
  const params = [...given].filter(([k]) => k !== "page_size" && k !== "page_number");
  if (endpoint.params.includes("page_size")) {
    params.push(
      ["page_size", String(Math.min(MAX_PAGE_SIZE, Math.max(1, Number(pageSize) || 25)))],
      ["page_number", String(Math.max(1, Number(pageNumber) || 1))]
    );
  }

  const started = Date.now();
  const data = await rexGet(path, params);
  return { path, params: Object.fromEntries(params), ms: Date.now() - started, data };
}
