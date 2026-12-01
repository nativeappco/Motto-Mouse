// Stock audit API.
//   GET /api/stock?q=9166_        every Rex product (size) matching a SKU, style code, box number or barcode
//   GET /api/stock?sku=9166_8     one SKU's stock and history in Rex and Shopify, merged into a timeline
import { getSession, json } from "../lib/auth.mjs";
import { RexNotConfigured, findProducts, getInventory, getMovements, getOrdersByNumber, getOutlets } from "../lib/rex.mjs";
import { SCOPE_HINT, findOrders, findVariants, isScopeError } from "../lib/shopify-stock.mjs";
import { ShopifyNotConfigured } from "../lib/shopify.mjs";
import {
  compareLevels,
  mergeTimeline,
  reportMarkdown,
  rexEvents,
  shopifyEvents,
  summariseMovements,
  summariseShopify,
} from "../lib/stock-audit.mjs";

const TERM = /^[A-Za-z0-9 _\-#./]{1,60}$/;

export default async (req) => {
  const session = getSession(req);
  if (!session) return json({ error: "Not signed in" }, 401);
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const url = new URL(req.url);
  const sku = (url.searchParams.get("sku") || "").trim();
  const q = (url.searchParams.get("q") || "").trim();
  const term = sku || q;
  if (!term) return json({ error: "Enter a SKU, style code or box number" }, 400);
  if (!TERM.test(term)) return json({ error: "Use letters, numbers, spaces, _ - # / . only" }, 400);

  try {
    if (sku) return json(await audit(sku.toUpperCase()));
    const products = await findProducts(q.toUpperCase().replace(/^#/, ""));
    console.log(`[stock] q="${q}" products=${products.length}`);
    return json({ query: q.toUpperCase(), products });
  } catch (err) {
    if (err instanceof RexNotConfigured) return json({ error: err.message }, 503);
    console.error("[stock] error", err);
    return json({ error: `Stock lookup failed: ${err.message}` }, 502);
  }
};

async function audit(sku) {
  // Rex and Shopify are read in parallel; a Shopify failure (usually a missing scope) is reported, not fatal.
  const [rex, shopify] = await Promise.all([auditRex(sku), auditShopify(sku)]);
  const comparison = compareLevels({ inventory: rex.inventory, outlets: rex.outlets, levels: shopify.levels });
  const rexSummary = summariseMovements(rex.movements);
  const shopifySummary = summariseShopify(shopify.events);
  const timeline = mergeTimeline(rexEvents(rex.movements, rex.orders), shopify.events);
  const generatedAt = new Date().toISOString();
  const report = reportMarkdown({
    sku,
    product: rex.product,
    comparison,
    rexSummary,
    shopifySummary,
    timeline,
    rexTotal: rex.total,
    rexTruncated: rex.truncated,
    shopifyError: shopify.error,
    shopifyTruncated: shopify.truncated,
    generatedAt,
  });
  console.log(`[stock] sku=${sku} rexMovements=${rex.movements.length} shopifyOrders=${shopify.orders.length}${shopify.error ? " shopifyError" : ""}`);
  return {
    sku,
    generatedAt,
    rex: {
      product: rex.product,
      siblings: rex.siblings,
      outlets: rex.outlets,
      total: rex.total,
      truncated: rex.truncated,
      summary: rexSummary,
      orders: Object.fromEntries(rex.orders),
    },
    shopify: {
      error: shopify.error,
      needsScopes: shopify.needsScopes,
      variants: shopify.variants,
      orders: shopify.orders,
      truncated: shopify.truncated,
      summary: shopifySummary,
    },
    comparison,
    timeline,
    report,
  };
}

async function auditRex(sku) {
  const [products, outlets] = await Promise.all([findProducts(sku), getOutlets()]);
  const product = products.find((p) => p.sku?.toUpperCase() === sku) ?? products[0] ?? null;
  // The other sizes of the style are offered as buttons, so the whole style can be worked through.
  const [inventory, log, siblings] = await Promise.all([
    product ? getInventory(product.id) : [],
    getMovements(sku),
    product?.style ? findProducts(product.style).catch(() => []) : [],
  ]);
  const movements = product ? log.movements.filter((m) => m.productId === product.id || m.sku?.toUpperCase() === sku) : log.movements;
  const orderNumbers = movements.filter((m) => m.type === "Invoice" && m.reference).map((m) => m.reference);
  let orders = new Map();
  try {
    orders = await getOrdersByNumber(orderNumbers.slice(0, 200));
  } catch (err) {
    console.warn("[stock] could not read Rex orders for movements", err.message);
  }
  return { product, siblings: siblings.filter((p) => p.id !== product?.id), outlets, inventory, movements, total: log.total, truncated: log.truncated, orders };
}

async function auditShopify(sku) {
  const out = { variants: [], levels: [], orders: [], events: [], truncated: false, error: null, needsScopes: false };
  try {
    out.variants = await findVariants(sku);
    out.levels = out.variants.flatMap((v) => v.levels);
  } catch (err) {
    return { ...out, ...shopifyFailure(err, "inventory") };
  }
  try {
    const { orders, truncated } = await findOrders(sku);
    out.orders = orders;
    out.truncated = truncated;
    out.events = shopifyEvents(sku, orders);
  } catch (err) {
    return { ...out, ...shopifyFailure(err, "orders") };
  }
  return out;
}

function shopifyFailure(err, what) {
  if (err instanceof ShopifyNotConfigured) return { error: `Shopify isn't connected: ${err.message}` };
  if (isScopeError(err)) {
    console.warn(`[stock] shopify ${what} refused for a missing scope:`, err.message);
    return { error: SCOPE_HINT, needsScopes: true };
  }
  console.error(`[stock] shopify ${what}`, err);
  return { error: `Shopify ${what} could not be read: ${err.message}` };
}

export const config = { path: "/api/stock" };
