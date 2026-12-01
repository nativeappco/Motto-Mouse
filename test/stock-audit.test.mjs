import assert from "node:assert/strict";
import { test } from "node:test";
import {
  changesStock,
  compareLevels,
  mergeTimeline,
  movementKind,
  reportMarkdown,
  rexEvents,
  shopifyEvents,
  summariseMovements,
  summariseShopify,
} from "../netlify/lib/stock-audit.mjs";
import { summariseMovement, summariseProduct } from "../netlify/lib/rex.mjs";
import { allowedPath } from "../netlify/lib/rex-endpoints.mjs";

const move = (over) => ({ type: "Invoice", soh: 0, available: 0, allocated: 0, transitIn: 0, transitOut: 0, outlet: "Online Warehouse", at: "2026-07-18T10:00:00+10:00", ...over });

test("a Rex movement is classified by its type and the direction of the stock change", () => {
  assert.equal(movementKind(move({ soh: -1 })), "sale");
  assert.equal(movementKind(move({ soh: 1 })), "return");
  assert.equal(movementKind(move({ soh: 0, available: -1, allocated: 1 })), "allocation");
  assert.equal(movementKind(move({ type: "ITO", soh: -1, transitOut: 1 })), "transfer-out");
  assert.equal(movementKind(move({ type: "ITO", soh: 1, transitIn: 1 })), "transfer-in");
  assert.equal(movementKind(move({ type: "ITO", soh: 0, available: 1, transitIn: -1 })), "transfer-in");
  assert.equal(movementKind(move({ type: "PO", soh: 24 })), "receipt");
  assert.equal(movementKind(move({ type: "PO", soh: 0 })), "on-order");
  assert.equal(movementKind(move({ type: "Stock Take", soh: -2 })), "stocktake");
  assert.equal(movementKind(move({ type: "Manual Adjustment", soh: 3 })), "adjustment");
  assert.equal(movementKind(move({ type: "Inventory Initialisation" })), "init");
  assert.equal(movementKind(move({ type: "Product Details Edited" })), "edit");
  assert.equal(movementKind(move({ type: "Something New", soh: -1 })), "adjustment");
  assert.equal(changesStock(move({ soh: 0, allocated: 1 })), false);
  assert.equal(changesStock(move({ soh: -1 })), true);
});

test("movements are summed per outlet with a totals row", () => {
  const rows = summariseMovements([
    move({ type: "PO", soh: 24 }),
    move({ type: "ITO", soh: -1, transitOut: 1 }),
    move({ type: "ITO", soh: 1, transitIn: 1, outlet: "Pines" }),
    move({ type: "ITO", soh: 0, transitIn: -1, available: 1, outlet: "Pines" }),
    move({ soh: -1, outlet: "Pines" }),
    move({ soh: 1, outlet: "Pines" }),
    move({ type: "Stock Take", soh: -2 }),
    move({ soh: 0, allocated: 1 }),
  ]);
  assert.deepEqual(rows.map((r) => r.outlet), ["Online Warehouse", "Pines", "All outlets"]);
  const [online, pines, all] = rows;
  assert.equal(online.received, 24);
  assert.equal(online.transferredOut, 1);
  assert.equal(online.adjusted, -2);
  assert.equal(online.net, 21);
  assert.equal(pines.transferredIn, 1);
  assert.equal(pines.sold, 1);
  assert.equal(pines.returned, 1);
  assert.equal(pines.net, 1);
  assert.equal(all.net, 22);
  assert.equal(all.movements, 6);
  assert.equal(summariseMovements([]).length, 0);
  assert.equal(summariseMovements([move({ soh: -1 })]).length, 1, "one outlet needs no totals row");
});

const order = (over) => ({
  name: "#197234",
  adminUrl: "https://admin.shopify.com/store/motto-au/orders/1",
  createdAt: "2026-07-20T01:00:00Z",
  cancelledAt: null,
  sourceName: "web",
  financialStatus: "PAID",
  fulfillmentStatus: "FULFILLED",
  retailLocation: null,
  lineItems: [{ sku: "9166_8", quantity: 1 }, { sku: "OTHER", quantity: 2 }],
  fulfillments: [{ createdAt: "2026-07-21T01:00:00Z", status: "SUCCESS", location: "Online Warehouse", lineItems: [{ sku: "9166_8", quantity: 1 }] }],
  refunds: [],
  ...over,
});

test("Shopify orders become sale, fulfilment, return and cancellation events for the SKU only", () => {
  const events = shopifyEvents("9166_8", [
    order(),
    order({
      name: "#197235",
      sourceName: "pos",
      retailLocation: "Brighton",
      fulfillments: [],
      refunds: [{ createdAt: "2026-07-25T01:00:00Z", lineItems: [{ sku: "9166_8", quantity: 1, restockType: "RETURN", restocked: true, location: "Brighton" }] }],
    }),
    order({ name: "#197236", lineItems: [{ sku: "OTHER", quantity: 1 }] }),
    order({ name: "#197237", cancelledAt: "2026-07-22T01:00:00Z", fulfillments: [], refunds: [{ createdAt: "2026-07-22T01:00:00Z", lineItems: [{ sku: "9166_8", quantity: 1, restockType: "NO_RESTOCK", restocked: false, location: null }] }] }),
  ]);
  assert.deepEqual(
    events.map((e) => [e.reference, e.kind, e.qty, e.location]),
    [
      ["#197234", "sale", -1, "Online"],
      ["#197234", "fulfilled", -1, "Online Warehouse"],
      ["#197235", "sale", -1, "Brighton"],
      ["#197235", "return", 1, "Brighton"],
      ["#197237", "sale", -1, "Online"],
      ["#197237", "refund", 0, "Online"],
      ["#197237", "cancelled", 0, "Online"],
    ]
  );
  assert.deepEqual(summariseShopify(events), { sold: 3, fulfilled: 1, returned: 1, refundedNotRestocked: 1, cancelled: 1 });
  assert.equal(events.every((e) => e.system === "shopify"), true);
});

test("the timeline merges both systems newest first and labels Rex orders", () => {
  const orders = new Map([["26-00076265", { channel: "motto-au", externalId: "197234", shopify: true }]]);
  const rex = rexEvents(
    [
      summariseMovement({ id: 1, created_on: "2026-07-18T10:00:00+10:00", outlet: { name: "Brighton" }, movement_type: "Invoice", origin: "Fulfilled via POS", comment: "Fulfilled items removed from allocation", reference_id: "26-00076265", quantity_soh: { before: 1, delta: -1, after: 0 }, quantity_available: { delta: 0 }, quantity_allocated: { delta: -1 } }),
      summariseMovement({ id: 2, created_on: "2026-07-18T09:00:00+10:00", outlet: { name: "Brighton" }, movement_type: "Invoice", origin: null, comment: "Invoice Status updated", reference_id: "26-00076265", quantity_soh: { delta: 0 }, quantity_available: { delta: -1 }, quantity_allocated: { delta: 1 } }),
    ],
    orders
  );
  assert.equal(rex[0].kind, "sale");
  assert.equal(rex[0].stock, true);
  assert.equal(rex[0].shopifyOrder, "197234");
  assert.match(rex[0].note, /Fulfilled via POS/);
  assert.match(rex[0].note, /motto-au order · Shopify #197234/);
  assert.equal(rex[1].kind, "allocation");
  assert.equal(rex[1].stock, false);

  const merged = mergeTimeline(rex, shopifyEvents("9166_8", [order({ createdAt: "2026-07-18T00:30:00Z" })]));
  assert.deepEqual(merged.map((e) => `${e.system}:${e.kind}`), ["shopify:fulfilled", "shopify:sale", "rex:sale", "rex:allocation"]);
});

test("levels are compared per location with totals and the difference Shopify minus Rex", () => {
  const c = compareLevels({
    outlets: [{ id: 6, name: "Online Warehouse" }, { id: 1, name: "Pines" }, { id: 2, name: "Mornington" }],
    inventory: [
      { outletId: 6, stockOnHand: 5, available: 4, allocated: 1, transitIn: 0, transitOut: 0, onOrder: 0, faulty: 0 },
      { outletId: 1, stockOnHand: 1, available: 1, allocated: 0, transitIn: 0, transitOut: 0, onOrder: 0, faulty: 0 },
      { outletId: 2, stockOnHand: 0, available: 0, allocated: 0, transitIn: 0, transitOut: 0, onOrder: 0, faulty: 0 },
    ],
    levels: [{ location: "Online Warehouse", available: 6, on_hand: 7, committed: 1, incoming: 0 }],
  });
  assert.deepEqual(c.rex.map((r) => r.outlet), ["Online Warehouse", "Pines"], "empty outlets are left out");
  assert.equal(c.rexTotals.stockOnHand, 6);
  assert.equal(c.rexTotals.available, 5);
  assert.equal(c.shopifyTotals.available, 6);
  assert.equal(c.availableDifference, 1);
  assert.equal(c.onHandDifference, 1);
  assert.equal(compareLevels({ inventory: [], outlets: [], levels: [] }).availableDifference, null);
});

test("the Markdown report has the stock table, the Rex summary and the timeline", () => {
  const comparison = compareLevels({
    outlets: [{ id: 6, name: "Online Warehouse" }],
    inventory: [{ outletId: 6, stockOnHand: 2, available: 2, allocated: 0, transitIn: 0, transitOut: 0, onOrder: 0, faulty: 0 }],
    levels: [{ location: "Online Warehouse", available: 3, on_hand: 3, committed: 0, incoming: 0 }],
  });
  const movements = [move({ soh: -1, reference: "26-1" })];
  const md = reportMarkdown({
    sku: "9166_8",
    product: summariseProduct({ id: 163387, supplier_sku: "9166_8", manufacturer_sku: "9166_", supplier_sku2: "B6778", short_description: "Black Tencel Liv Top", attributes: [{ name: "Size", value: { name: "8" } }, { name: "Colour", value: { name: "BLACK" } }], sales_channels: [{ shopify_channel: true, enabled: true }] }),
    comparison,
    rexSummary: summariseMovements(movements),
    shopifySummary: summariseShopify([]),
    timeline: mergeTimeline(rexEvents(movements)),
    rexTotal: 1,
    rexTruncated: false,
    shopifyError: null,
    shopifyTruncated: false,
    generatedAt: "2026-12-01T02:00:00.000Z",
  });
  assert.match(md, /^# Stock audit: 9166_8 · Black Tencel Liv Top/);
  assert.match(md, /Style 9166_ · Box B6778 · Size 8 · BLACK · Rex product id 163387/);
  assert.match(md, /\| Rex \| Online Warehouse \| 2 \| 2 \| 0 \| 0 \| 0 \|/);
  assert.match(md, /Shopify available minus Rex available: \*\*\+1\*\*/);
  assert.match(md, /\| Online Warehouse \| 0 \| 1 \| 0 \| 0 \| 0 \| 0 \| -1 \|/);
  assert.match(md, /\| Rex \| Sold \| -1 \| Online Warehouse \| 26-1 \|/);
  const noShopify = reportMarkdown({ sku: "X", product: null, comparison: compareLevels({}), rexSummary: [], shopifySummary: summariseShopify([]), timeline: [], shopifyError: "Shopify isn't connected" });
  assert.match(noShopify, /\| Shopify \| — \| Shopify isn't connected/);
  assert.match(noShopify, /No stock movements in Rex\./);
});

test("Rex product summaries pull size and colour out of the attributes", () => {
  const p = summariseProduct({
    id: 1,
    supplier_sku: "9166_10",
    manufacturer_sku: "9166_",
    supplier_sku2: "B6778",
    short_description: "Black Tencel Liv Top",
    product_type: { name: "Top" },
    attributes: [{ name: "Size", value: { name: "10" } }, { name: "Colour", value: { name: "BLACK" } }, { name: "Season", value: { name: "SP26" } }],
    sales_channels: [{ shopify_channel: false, enabled: true }, { shopify_channel: true, enabled: true }],
    inventory: [{ outlet: { id: 6, name: "Online Warehouse" }, quantity_available: 3, quantity_on_order: 0 }],
  });
  assert.equal(p.size, "10");
  assert.equal(p.colour, "BLACK");
  assert.equal(p.season, "SP26");
  assert.equal(p.shopifyChannel, true);
  assert.deepEqual(p.inventory, [{ outletId: 6, outlet: "Online Warehouse", available: 3, onOrder: 0 }]);
});

test("the Rex explorer only allows the documented GET endpoints", () => {
  assert.equal(allowedPath("/products"), true);
  assert.equal(allowedPath("/products/163387"), true);
  assert.equal(allowedPath("/orders/528675/orderitems"), true);
  assert.equal(allowedPath("/inventorymovementlogs"), true);
  assert.equal(allowedPath("/auth/token"), false);
  assert.equal(allowedPath("/products/163387/suppliers/../../orders"), false);
  assert.equal(allowedPath("https://evil.example/products"), false);
  assert.equal(allowedPath(""), false);
});
