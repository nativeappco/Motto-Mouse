// Shopify's side of the stock audit: a SKU's inventory levels and the orders it appears in.
// Needs the read_inventory, read_locations, read_orders and read_all_orders scopes (orders older than 60 days
// are hidden without the last one), which the app version in the Dev Dashboard has to grant.
import { graphql } from "./shopify.mjs";
import { shopDomain } from "./shopify-auth.mjs";

const QUANTITY_NAMES = ["available", "on_hand", "committed", "incoming", "reserved", "damaged", "safety_stock", "quality_control"];

// True when Shopify refused because the connection lacks a scope.
export function isScopeError(err) {
  return /access denied|ACCESS_DENIED|not approved to access|required access/i.test(err?.message ?? "");
}

export const SCOPE_HINT =
  "Mouse's Shopify connection can't read orders or inventory yet. Add read_orders, read_all_orders, read_inventory and read_locations to the app version in the Dev Dashboard, then reconnect Shopify from Field mapping (Shopify menu).";

function adminUrl(kind, gid) {
  return `https://admin.shopify.com/store/${shopDomain().replace(".myshopify.com", "")}/${kind}/${String(gid).split("/").pop()}`;
}

// Variants whose SKU is exactly `sku` (Shopify's sku: filter also matches prefixes), each with its inventory
// levels per location.
export async function findVariants(sku) {
  const wanted = String(sku).trim().toUpperCase();
  const data = await graphql(
    `query VariantsBySku($q: String!, $names: [String!]!) {
      productVariants(first: 20, query: $q) {
        nodes {
          id sku title displayName
          product { id title status }
          inventoryItem {
            id tracked inventoryHistoryUrl
            inventoryLevels(first: 20) {
              nodes { location { id name } quantities(names: $names) { name quantity } updatedAt }
            }
          }
        }
      }
    }`,
    { q: `sku:${quote(wanted)}`, names: QUANTITY_NAMES }
  );
  return data.productVariants.nodes
    .filter((v) => String(v.sku ?? "").trim().toUpperCase() === wanted)
    .map((v) => ({
      id: v.id,
      sku: v.sku,
      title: v.displayName ?? `${v.product.title} · ${v.title}`,
      productTitle: v.product.title,
      productStatus: v.product.status,
      adminUrl: adminUrl("products", v.product.id),
      tracked: v.inventoryItem?.tracked ?? null,
      inventoryHistoryUrl: v.inventoryItem?.inventoryHistoryUrl ?? null,
      levels: (v.inventoryItem?.inventoryLevels?.nodes ?? []).map((l) => ({
        locationId: l.location.id,
        location: l.location.name,
        updatedAt: l.updatedAt,
        ...Object.fromEntries(l.quantities.map((q) => [q.name, q.quantity])),
      })),
    }));
}

// Orders containing the SKU, newest first, with the line items, fulfilments and refunds that mention it.
// Each page is kept small so the query stays under Shopify's cost limit.
export async function findOrders(sku, { maxPages = 7 } = {}) {
  const wanted = String(sku).trim().toUpperCase();
  const orders = [];
  let after = null;
  let truncated = false;
  for (let page = 0; ; page++) {
    if (page >= maxPages) {
      truncated = true;
      break;
    }
    const data = await graphql(
      `query OrdersBySku($q: String!, $after: String) {
        orders(first: 15, query: $q, sortKey: CREATED_AT, reverse: true, after: $after) {
          nodes {
            id name createdAt cancelledAt sourceName
            displayFinancialStatus displayFulfillmentStatus returnStatus
            retailLocation { name }
            lineItems(first: 30) { nodes { sku quantity currentQuantity } }
            fulfillments { createdAt status location { name } fulfillmentLineItems(first: 10) { nodes { quantity lineItem { sku } } } }
            refunds { createdAt note refundLineItems(first: 10) { nodes { quantity restockType restocked location { name } lineItem { sku } } } }
          }
          pageInfo { hasNextPage endCursor }
        }
      }`,
      { q: `sku:${quote(wanted)}`, after }
    );
    for (const o of data.orders.nodes) orders.push(summariseOrder(o));
    if (!data.orders.pageInfo.hasNextPage) break;
    after = data.orders.pageInfo.endCursor;
  }
  return { orders, truncated };
}

function summariseOrder(o) {
  return {
    id: o.id,
    name: o.name,
    adminUrl: adminUrl("orders", o.id),
    createdAt: o.createdAt,
    cancelledAt: o.cancelledAt ?? null,
    sourceName: o.sourceName ?? null,
    financialStatus: o.displayFinancialStatus ?? null,
    fulfillmentStatus: o.displayFulfillmentStatus ?? null,
    returnStatus: o.returnStatus ?? null,
    retailLocation: o.retailLocation?.name ?? null,
    lineItems: o.lineItems.nodes.map((l) => ({ sku: l.sku, quantity: l.quantity, currentQuantity: l.currentQuantity })),
    fulfillments: o.fulfillments.map((f) => ({
      createdAt: f.createdAt,
      status: f.status,
      location: f.location?.name ?? null,
      lineItems: f.fulfillmentLineItems.nodes.map((l) => ({ sku: l.lineItem?.sku ?? null, quantity: l.quantity })),
    })),
    refunds: o.refunds.map((r) => ({
      createdAt: r.createdAt,
      note: r.note ?? null,
      lineItems: r.refundLineItems.nodes.map((l) => ({
        sku: l.lineItem?.sku ?? null,
        quantity: l.quantity,
        restockType: l.restockType,
        restocked: l.restocked,
        location: l.location?.name ?? null,
      })),
    })),
  };
}

// A search term quoted for Shopify's query syntax.
function quote(s) {
  return `"${String(s).replace(/["\\]/g, "\\$&")}"`;
}
