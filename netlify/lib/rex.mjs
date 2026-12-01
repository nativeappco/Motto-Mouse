// Retail Express (Rex) REST API v2.1 client. Read only.
// Auth: GET /auth/token with the API key in x-api-key returns a bearer token that lasts an hour; every other
// call sends both the key and the token. Spec: https://developer.retailexpress.com.au/retail-express-api
// (the OpenAPI document is at .../apis/5aee6e1e-b985-4e6f-b1f6-acc7e3d75abc/versions/210b509a-613e-44ac-a87b-ef6c22c23a2c.md).
// Limits: 300 requests a minute, 100,000 a day, 60 s per request.

export const REX_BASE = process.env.REX_API_BASE || "https://api.retailexpress.com.au/v2.1";
export const MAX_PAGE_SIZE = 250;

export class RexNotConfigured extends Error {}

function apiKey() {
  const key = process.env.REX_API_KEY || process.env.REX_API;
  if (!key) throw new RexNotConfigured("REX_API_KEY is not configured");
  return key;
}

// The token is cached per warm function instance and fetched again a minute before Rex says it expires.
let token = null;
let tokenExpiresAt = 0;

async function accessToken({ force = false } = {}) {
  if (!force && token && Date.now() < tokenExpiresAt - 60_000) return token;
  const res = await fetch(`${REX_BASE}/auth/token`, { headers: { "x-api-key": apiKey(), Accept: "application/json" } });
  if (!res.ok) throw new Error(`Rex auth ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = await res.json();
  token = body.access_token;
  const expires = Date.parse(body.expires_on);
  tokenExpiresAt = Number.isNaN(expires) ? Date.now() + 55 * 60_000 : expires;
  return token;
}

// GET one Rex resource. `params` is an object or a list of [name, value] pairs; null values are left out.
export async function rexGet(path, params = {}, { retriedAuth = false } = {}) {
  const url = new URL(`${REX_BASE}${path.startsWith("/") ? "" : "/"}${path}`);
  const pairs = Array.isArray(params) ? params : Object.entries(params);
  for (const [k, v] of pairs) if (v != null && v !== "") url.searchParams.append(k, String(v));
  const res = await fetch(url, {
    headers: { "x-api-key": apiKey(), Authorization: `Bearer ${await accessToken({ force: retriedAuth })}`, Accept: "application/json" },
  });
  if (res.status === 401 && !retriedAuth) return rexGet(path, params, { retriedAuth: true });
  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 300);
    try {
      const body = JSON.parse(text);
      detail = body.detail || body.message || body.title || detail;
    } catch {
      // not JSON
    }
    const err = new Error(`Rex ${res.status}: ${detail}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

// Every page of a list endpoint, newest page first if `order_by` says so. Stops after `maxPages` and says so.
export async function rexList(path, params = {}, { maxPages = 8, pageSize = MAX_PAGE_SIZE } = {}) {
  const out = [];
  let page = 1;
  let total = null;
  for (; page <= maxPages; page++) {
    const body = await rexGet(path, { ...params, page_number: page, page_size: pageSize });
    const data = body?.data ?? [];
    out.push(...data);
    total = body?.total_records ?? total;
    if (data.length < pageSize || (total != null && out.length >= total)) return { data: out, total: total ?? out.length, truncated: false };
  }
  return { data: out, total: total ?? out.length, truncated: true };
}

// ---------- Products ----------
// Rex calls the size-level SKU "supplier_sku" (9166_8), the style "manufacturer_sku" (9166_) and keeps the
// Motto box number in "supplier_sku2" (B6778). The PLU search matches any of them, plus product ids and barcodes.
export function summariseProduct(p) {
  const attr = (name) => p.attributes?.find((a) => a.name === name)?.value?.name ?? null;
  return {
    id: p.id,
    sku: p.supplier_sku ?? null,
    style: p.manufacturer_sku ?? null,
    box: p.supplier_sku2 ?? null,
    description: p.short_description ?? null,
    type: p.product_type?.name ?? null,
    size: attr("Size"),
    colour: attr("Colour"),
    season: attr("Season"),
    brand: attr("Brand"),
    disabled: Boolean(p.disabled),
    sellPrice: p.sell_price_inc ?? null,
    shopifyChannel: p.sales_channels?.some((c) => c.shopify_channel && c.enabled) ?? false,
    lastSoldOn: p.last_sold_on ?? null,
    lastFulfilledOn: p.last_fulfiled_on ?? null,
    createdOn: p.created_on ?? null,
    modifiedOn: p.modified_on ?? null,
    inventory: (p.inventory ?? []).map((i) => ({
      outletId: i.outlet?.id ?? null,
      outlet: i.outlet?.name ?? null,
      available: i.quantity_available ?? null,
      onOrder: i.quantity_on_order ?? null,
    })),
  };
}

// Products matching a SKU, style code, box number, product id or barcode. Exact matches only.
export async function findProducts(plu) {
  const body = await rexGet("/products", { plu, autocomplete: "false", include_inventory: "true", page_size: 100 });
  return (body?.data ?? []).map(summariseProduct).sort((a, b) => sizeOrder(a.size) - sizeOrder(b.size));
}

export async function getProduct(id) {
  const body = await rexGet(`/products/${encodeURIComponent(id)}`);
  return body ? summariseProduct(body) : null;
}

function sizeOrder(size) {
  const n = Number.parseInt(size, 10);
  return Number.isNaN(n) ? 999 : n;
}

// ---------- Outlets ----------
let outletCache = null;
let outletFetchedAt = 0;
export async function getOutlets(force = false) {
  if (!force && outletCache && Date.now() - outletFetchedAt < 60 * 60_000) return outletCache;
  const body = await rexGet("/outlets", { page_size: 100 });
  outletCache = (body?.data ?? []).map((o) => ({ id: o.id, name: o.name, enabled: Boolean(o.enabled), type: o.store_type?.name ?? null }));
  outletFetchedAt = Date.now();
  return outletCache;
}

// ---------- Inventory ----------
// Stock on hand, available, allocated and the in-transit counts per outlet for one or more products.
export async function getInventory(productIds) {
  const ids = [].concat(productIds).filter(Boolean);
  if (ids.length === 0) return [];
  const { data } = await rexList("/inventory", { product_id: ids.join(","), order_by: "modified_on desc" }, { maxPages: 4 });
  return data.map((i) => ({
    productId: i.product_id,
    outletId: i.outlet_id,
    stockOnHand: i.stock_on_hand ?? 0,
    available: i.available ?? 0,
    allocated: i.allocated ?? 0,
    picked: i.picked ?? 0,
    transitIn: i.transit_in ?? 0,
    transitOut: i.transit_out ?? 0,
    onOrder: i.on_order ?? 0,
    faulty: i.faulty ?? 0,
    binLocation: i.bin_location ?? null,
    modifiedOn: i.modified_on ?? null,
    lastSoldOn: i.last_sold_on ?? null,
    lastFulfilledOn: i.last_fulfiled_on ?? null,
  }));
}

// ---------- Movement log ----------
// Every stock movement for one SKU, newest first: sales (Invoice), transfers (ITO), receipts (PO),
// adjustments, stock takes and so on, each with the before/after of every quantity bucket.
export async function getMovements(sku, { maxPages = 8 } = {}) {
  const { data, total, truncated } = await rexList(
    "/inventorymovementlogs",
    { plu: sku, order_by: "created_on desc" },
    { maxPages }
  );
  return { total, truncated, movements: data.map(summariseMovement) };
}

export function summariseMovement(m) {
  const delta = (bucket) => Number(m[bucket]?.delta ?? 0);
  return {
    id: m.id,
    at: m.created_on,
    outletId: m.outlet?.id ?? null,
    outlet: m.outlet?.name ?? null,
    productId: m.product?.id ?? null,
    sku: m.product?.supplier_sku ?? null,
    type: m.movement_type ?? null,
    origin: m.origin ?? null,
    comment: m.comment ?? null,
    reference: m.reference_id ?? null,
    by: m.created_by ? `${m.created_by.first_name ?? ""} ${m.created_by.surname ?? ""}`.trim() || null : null,
    soh: delta("quantity_soh"),
    sohAfter: m.quantity_soh?.after ?? null,
    available: delta("quantity_available"),
    allocated: delta("quantity_allocated"),
    picked: delta("quantity_picked"),
    transitIn: delta("quantity_in_transit_inbound"),
    transitOut: delta("quantity_in_transit_outbound"),
    onOrder: delta("quantity_onorder"),
    faulty: delta("quantity_faulty"),
    onReturn: delta("quantity_onreturn"),
  };
}

// ---------- Orders ----------
// The sales channel, status and Shopify reference of the orders behind Invoice movements. Customer details are
// left out: the audit is about stock. Rex's filter takes `|` between values; order numbers hold no `|` or `,`.
export async function getOrdersByNumber(orderNumbers) {
  const numbers = [...new Set([].concat(orderNumbers).filter((n) => /^[\w-]+$/.test(String(n))))];
  const out = new Map();
  for (let i = 0; i < numbers.length; i += 100) {
    const chunk = numbers.slice(i, i + 100);
    const filter = chunk.length === 1 ? `order_number:eq:${chunk[0]}` : `order_number:in:${chunk.join("|")}`;
    const { data } = await rexList("/orders", { filter_by: filter }, { maxPages: 2 });
    for (const o of data) out.set(o.order_number, summariseOrder(o));
  }
  return out;
}

export function summariseOrder(o) {
  return {
    id: o.id,
    number: o.order_number,
    externalId: o.ext_unique_id ?? null,
    channel: o.sales_channel?.name ?? null,
    shopify: Boolean(o.sales_channel?.shopify_channel),
    status: o.order_status?.status ?? null,
    outlet: o.outlet?.name ?? null,
    total: o.order_total ?? null,
    createdOn: o.created_on ?? null,
    fulfilledOn: o.fulfilled_in_full_on ?? null,
    originalOrderId: o.original_order_id ?? null,
  };
}
