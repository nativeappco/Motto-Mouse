// The Mouse MCP server: the Stock page's Rex and Shopify reads as tools Claude can call.
// Model Context Protocol, Streamable HTTP transport, stateless: every request carries one JSON-RPC message
// and gets one JSON response. There is no session, no SSE stream and nothing here writes to Rex or Shopify.
import { createHash, timingSafeEqual } from "node:crypto";
import { TERM, audit } from "./audit.mjs";
import { REX_BASE, RexNotConfigured, findProducts, getInventory, getMovements, getOrdersByNumber, getOutlets, getProduct } from "./rex.mjs";
import { REX_ENDPOINTS } from "./rex-endpoints.mjs";
import { RexQueryError, rexQuery } from "./rex-query.mjs";
import { KIND_LABELS, movementKind, summariseMovements } from "./stock-audit.mjs";

export const SERVER_INFO = { name: "motto-mouse", version: "1.0.0" };
export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
// Tool results are text; past this many characters Claude gets a note instead of the rest.
const MAX_RESULT_CHARS = 120_000;

const INSTRUCTIONS = `Motto's stock data, read live from Retail Express (Rex, the POS and warehouse system) and Shopify.
Rex SKU naming: a size SKU looks like 9166_8 (style 9166, size 8), a style code is 9166_ and a box number is B6778.
Rex outlets: Pines (1), Mornington (2), Williamstown (3), Brighton (4), Niddrie (5), Online Warehouse (6), Repairs (7).
Start a stock discrepancy with stock_audit, which gives both systems' stock, every Rex movement and every Shopify
order for one SKU in one timeline. Use rex_query for anything the other tools don't cover. Everything is read-only.`;

// ---------- Auth ----------
// One shared token, set as MCP_TOKEN on the site. Sent as `Authorization: Bearer <token>` (Claude Code, Claude
// Desktop) or in the URL as /mcp/<token> (claude.ai custom connectors, which can't send headers).
export function authorised(req, params = {}) {
  const expected = process.env.MCP_TOKEN;
  if (!expected || expected.length < 32) return false;
  const header = req.headers.get("authorization") || "";
  const bearer = header.replace(/^Bearer\s+/i, "").trim();
  const candidate = bearer || params.token || "";
  if (!candidate) return false;
  const a = createHash("sha256").update(candidate).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

// ---------- Tools ----------
const sku = { type: "string", description: "A Rex size SKU such as 9166_8. Case doesn't matter." };

export const TOOLS = [
  {
    name: "stock_audit",
    description:
      "Audit one SKU across Retail Express and Shopify: stock now in every Rex outlet and Shopify location " +
      "(with the difference), every Rex movement summed per outlet (received, sold, returned, transferred, " +
      "adjusted, net), Shopify's orders for the SKU (sold, fulfilled, returned, refunded, cancelled) and both " +
      "systems' events merged into one timeline, newest first. Start here for a stock discrepancy. " +
      "Returns a Markdown report; pass format \"json\" for the full data behind it.",
    inputSchema: {
      type: "object",
      properties: {
        sku,
        format: { type: "string", enum: ["markdown", "json"], description: "markdown (default) or json" },
      },
      required: ["sku"],
      additionalProperties: false,
    },
    run: async ({ sku: s, format }) => {
      const result = await audit(term(s));
      if (format === "json") {
        const { report, ...rest } = result;
        return rest;
      }
      return result.report;
    },
  },
  {
    name: "rex_find_products",
    description:
      "Find Rex products by SKU (9166_8), style code (9166_), box number (B6778), barcode or Rex product id. " +
      "Exact matches only: a style code returns every size. Each product comes with its stock per outlet " +
      "(available and on order), price, Shopify channel flag and whether it is disabled.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "SKU, style code, box number, barcode or product id" } },
      required: ["query"],
      additionalProperties: false,
    },
    run: async ({ query }) => ({ query: term(query).replace(/^#/, ""), products: await findProducts(term(query).replace(/^#/, "")) }),
  },
  {
    name: "rex_product",
    description: "One Rex product by its numeric Rex product id, with its stock per outlet.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "integer", description: "Rex product id", minimum: 1 } },
      required: ["id"],
      additionalProperties: false,
    },
    run: async ({ id }) => (await getProduct(id)) ?? { error: `No Rex product with id ${id}` },
  },
  {
    name: "rex_stock",
    description:
      "Rex stock for one SKU in every outlet: stock on hand, available, allocated, picked, in transit in and " +
      "out, on order, faulty, bin location, last sold and last fulfilled dates. Outlets holding nothing are included.",
    inputSchema: { type: "object", properties: { sku }, required: ["sku"], additionalProperties: false },
    run: async ({ sku: s }) => {
      const products = await findProducts(term(s));
      const product = products.find((p) => p.sku?.toUpperCase() === term(s)) ?? products[0];
      if (!product) return { error: `No Rex product matches ${term(s)}` };
      const [inventory, outlets] = await Promise.all([getInventory(product.id), getOutlets()]);
      const name = new Map(outlets.map((o) => [o.id, o.name]));
      return { product, inventory: inventory.map((i) => ({ outlet: name.get(i.outletId) ?? String(i.outletId), ...i })) };
    },
  },
  {
    name: "rex_movements",
    description:
      "Rex's inventory movement log for one SKU, newest first: sales and returns (Invoice), transfers between " +
      "outlets (ITO), purchase order receipts (PO), stock takes, manual adjustments and initialisations, each " +
      "with the change to stock on hand and the other quantity buckets, its reference (invoice, transfer or PO " +
      "number) and who made it. Also returns the movements summed per outlet. Each page is 250 movements.",
    inputSchema: {
      type: "object",
      properties: {
        sku,
        max_pages: { type: "integer", minimum: 1, maximum: 20, description: "Pages of 250 to read, newest first. Default 4." },
      },
      required: ["sku"],
      additionalProperties: false,
    },
    run: async ({ sku: s, max_pages }) => {
      const { total, truncated, movements } = await getMovements(term(s), { maxPages: max_pages ?? 4 });
      return {
        sku: term(s),
        total,
        truncated,
        kinds: KIND_LABELS,
        summary: summariseMovements(movements),
        movements: movements.map((m) => ({ kind: movementKind(m), ...m })),
      };
    },
  },
  {
    name: "rex_orders",
    description:
      "Rex orders by order number (the reference on an Invoice movement): sales channel, whether it came from " +
      "Shopify and the Shopify order number (externalId), status, outlet, total and dates. No customer details.",
    inputSchema: {
      type: "object",
      properties: {
        order_numbers: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 200, description: "Rex order numbers" },
      },
      required: ["order_numbers"],
      additionalProperties: false,
    },
    run: async ({ order_numbers }) => Object.fromEntries(await getOrdersByNumber(order_numbers)),
  },
  {
    name: "rex_outlets",
    description: "Rex's outlets (stores and warehouses) with their ids, which every other tool's outlet ids refer to.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: () => getOutlets(),
  },
  {
    name: "rex_endpoints",
    description:
      "The Retail Express API's read-only (GET) endpoints that rex_query can call, with each one's parameters. " +
      "Give a word to narrow the list (e.g. \"order\", \"customer\", \"voucher\").",
    inputSchema: {
      type: "object",
      properties: { search: { type: "string", description: "Only endpoints whose path or summary contains this" } },
      additionalProperties: false,
    },
    run: ({ search }) => {
      const q = (search || "").toLowerCase();
      const endpoints = REX_ENDPOINTS.filter((e) => !q || e.path.toLowerCase().includes(q) || e.summary.toLowerCase().includes(q));
      return {
        base: REX_BASE,
        filters: "filter_by=field:op:value with ops eq, neq, lt, lte, gt, gte, in (a|b|c), notin, contains, startswith, endswith, isnull, isnotnull; order_by=\"field asc\"",
        endpoints,
      };
    },
  },
  {
    name: "rex_query",
    description:
      "Call any read-only Retail Express endpoint and get the raw JSON. path is the endpoint (e.g. /products, " +
      "/orders/123, /inventorymovementlogs), query its parameters as a query string the way the Rex docs write " +
      "them (e.g. plu=9166_8&autocomplete=false, or filter_by=order_number:eq:528675). Paged endpoints return " +
      "{data, page_number, page_size, total_records}. Use rex_endpoints to see what exists.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Endpoint path, starting with /" },
        query: { type: "string", description: "Query string, e.g. filter_by=created_on:gt:2026-01-01&order_by=created_on desc" },
        page_size: { type: "integer", minimum: 1, maximum: 250, description: "Default 25, max 250" },
        page_number: { type: "integer", minimum: 1, description: "Default 1" },
      },
      required: ["path"],
      additionalProperties: false,
    },
    run: ({ path, query, page_size, page_number }) => rexQuery({ path, query: query || "", pageSize: page_size, pageNumber: page_number }),
  },
].map((t) => ({ ...t, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true } }));

const toolByName = new Map(TOOLS.map((t) => [t.name, t]));

function term(value) {
  const s = String(value ?? "").trim().toUpperCase();
  if (!TERM.test(s)) throw new ToolError("Use letters, numbers, spaces, _ - # / . only (1 to 60 characters).");
  return s;
}

class ToolError extends Error {}

// ---------- JSON-RPC ----------
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

const rpcError = (id, code, message, data) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } });
const rpcResult = (id, result) => ({ jsonrpc: "2.0", id, result });

// Handles one parsed JSON-RPC message. Returns the response object, or null for a notification (nothing to send).
export async function handleMessage(message, { who = "mcp" } = {}) {
  if (!message || typeof message !== "object" || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return rpcError(message?.id, INVALID_REQUEST, "Not a JSON-RPC 2.0 request");
  }
  const { id, method, params = {} } = message;
  const isNotification = id === undefined;

  switch (method) {
    case "initialize": {
      const asked = params.protocolVersion;
      const protocolVersion = PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[1];
      return rpcResult(id, { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
    }
    case "ping":
      return isNotification ? null : rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: TOOLS.map(({ run, ...t }) => t) });
    case "tools/call":
      return rpcResult(id, await callTool(params, who));
    default:
      if (isNotification) return null; // notifications/initialized, notifications/cancelled and friends
      return rpcError(id, METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}

async function callTool(params, who) {
  const tool = toolByName.get(params?.name);
  if (!tool) throw Object.assign(new Error(`Unknown tool: ${params?.name}`), { rpcCode: INVALID_PARAMS });
  const args = params.arguments ?? {};
  const started = Date.now();
  try {
    const result = await tool.run(args);
    console.log(`[mcp] ${who} ${tool.name} ${JSON.stringify(args)} ${Date.now() - started}ms`);
    return { content: [{ type: "text", text: asText(result) }] };
  } catch (err) {
    const message = describe(err);
    console.warn(`[mcp] ${who} ${tool.name} ${JSON.stringify(args)} failed: ${message}`);
    return { content: [{ type: "text", text: message }], isError: true };
  }
}

function describe(err) {
  if (err instanceof RexNotConfigured) return `Rex isn't configured on the site: ${err.message}`;
  if (err instanceof RexQueryError || err instanceof ToolError) return err.message;
  if (err?.status) return `Rex answered ${err.status}: ${err.message}`;
  return err?.message || String(err);
}

function asText(result) {
  const text = typeof result === "string" ? result : JSON.stringify(result, null, 1);
  if (text.length <= MAX_RESULT_CHARS) return text;
  return `${text.slice(0, MAX_RESULT_CHARS)}\n\n[Result cut at ${MAX_RESULT_CHARS.toLocaleString()} characters. Ask for fewer pages or a narrower query.]`;
}

// Handles a request body (one message, or a JSON-RPC batch from an older client). Returns the body to send, or
// null when there is nothing to send (all notifications), plus the HTTP status.
export async function handleBody(text, context) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { status: 400, body: rpcError(null, PARSE_ERROR, "Body is not JSON") };
  }
  const messages = Array.isArray(parsed) ? parsed : [parsed];
  if (messages.length === 0) return { status: 400, body: rpcError(null, INVALID_REQUEST, "Empty batch") };

  const responses = [];
  for (const message of messages) {
    try {
      const response = await handleMessage(message, context);
      if (response) responses.push(response);
    } catch (err) {
      console.error("[mcp] error", err);
      responses.push(rpcError(message?.id, err.rpcCode ?? INTERNAL_ERROR, err.message));
    }
  }
  if (responses.length === 0) return { status: 202, body: null };
  return { status: 200, body: Array.isArray(parsed) ? responses : responses[0] };
}
