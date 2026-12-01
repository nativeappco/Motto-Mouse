// MCP server endpoint. Claude connects here to read Rex and Shopify stock data through the tools in lib/mcp.mjs.
//   POST /mcp          with `Authorization: Bearer <MCP_TOKEN>`   (Claude Code, Claude Desktop, the API)
//   POST /mcp/<token>  the token in the URL                      (claude.ai custom connectors)
import { json } from "../lib/auth.mjs";
import { authorised, handleBody } from "../lib/mcp.mjs";

export default async (req, context) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { Allow: "POST, OPTIONS" } });
  if (!process.env.MCP_TOKEN) return json({ error: "The MCP server is off: set MCP_TOKEN on the site to turn it on." }, 503);
  if (!authorised(req, context?.params)) {
    return json({ error: "Unauthorized" }, 401, { "WWW-Authenticate": 'Bearer realm="motto-mouse"' });
  }
  // No SSE stream and no sessions, so GET (listen) and DELETE (end session) have nothing to do.
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, { Allow: "POST, OPTIONS" });

  const text = await req.text();
  const { status, body } = await handleBody(text, { who: context?.params?.token ? "url" : "bearer" });
  if (body === null) return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  return json(body, status);
};

export const config = { path: ["/mcp", "/mcp/:token"] };
