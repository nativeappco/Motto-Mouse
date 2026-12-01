// Stock audit: puts one SKU's history in Rex (Retail Express) and Shopify side by side so a discrepancy between
// the two can be traced to the movement that caused it. Pure functions; the data comes from rex.mjs and
// shopify-stock.mjs.

// ---------- Rex movements ----------
// What a movement log entry did to stock, from its type and the direction of the stock-on-hand change.
// Rex types seen at Motto: Invoice (a sale, return or allocation), ITO (inter-outlet transfer), PO (purchase
// order receipt), Manual Adjustment, Stock Take, Inventory Initialisation, Product Details Edited.
export function movementKind(m) {
  const type = (m.type ?? "").toLowerCase();
  const soh = Number(m.soh ?? 0);
  if (type === "invoice") {
    if (soh < 0) return "sale";
    if (soh > 0) return "return";
    return "allocation";
  }
  if (type === "ito") {
    // A transfer is logged in steps: stock leaves the sending outlet (soh down, transit out up), arrives at the
    // receiving one (soh up, transit in up), then is made available there (transit in down, available up).
    if (soh < 0) return "transfer-out";
    if (soh > 0) return "transfer-in";
    if (Number(m.transitIn ?? 0) !== 0) return "transfer-in";
    if (Number(m.transitOut ?? 0) !== 0) return "transfer-out";
    return "transfer";
  }
  if (type === "po") return soh > 0 ? "receipt" : "on-order";
  if (type === "stock take") return "stocktake";
  if (type === "manual adjustment") return "adjustment";
  if (type === "inventory initialisation") return "init";
  if (type === "product details edited") return "edit";
  if (soh !== 0) return "adjustment";
  return "other";
}

export const KIND_LABELS = {
  sale: "Sold",
  return: "Returned",
  allocation: "Allocation",
  "transfer-out": "Transfer out",
  "transfer-in": "Transfer in",
  transfer: "Transfer",
  receipt: "Received",
  "on-order": "On order",
  stocktake: "Stock take",
  adjustment: "Adjustment",
  init: "Created",
  edit: "Details edited",
  other: "Other",
};

// Kinds that change stock on hand, so they belong in the summary and the shared timeline.
const STOCK_KINDS = new Set(["sale", "return", "transfer-out", "transfer-in", "receipt", "stocktake", "adjustment", "init", "other"]);

export function changesStock(m) {
  return Number(m.soh ?? 0) !== 0 && STOCK_KINDS.has(movementKind(m));
}

// Per outlet: how much came in and went out, by kind, and the net of it all. Rows are in the order outlets
// first appear in the log, with a totals row last.
export function summariseMovements(movements) {
  const rows = new Map();
  const row = (outlet) => {
    if (!rows.has(outlet)) {
      rows.set(outlet, { outlet, received: 0, sold: 0, returned: 0, transferredIn: 0, transferredOut: 0, adjusted: 0, net: 0, movements: 0 });
    }
    return rows.get(outlet);
  };
  for (const m of movements) {
    const soh = Number(m.soh ?? 0);
    if (soh === 0) continue;
    const r = row(m.outlet ?? "Unknown outlet");
    const kind = movementKind(m);
    if (kind === "receipt") r.received += soh;
    else if (kind === "sale") r.sold += -soh;
    else if (kind === "return") r.returned += soh;
    else if (kind === "transfer-in") r.transferredIn += soh;
    else if (kind === "transfer-out") r.transferredOut += -soh;
    else r.adjusted += soh;
    r.net += soh;
    r.movements++;
  }
  const out = [...rows.values()];
  if (out.length > 1) {
    const total = { outlet: "All outlets", received: 0, sold: 0, returned: 0, transferredIn: 0, transferredOut: 0, adjusted: 0, net: 0, movements: 0 };
    for (const r of out) for (const k of Object.keys(total)) if (k !== "outlet") total[k] += r[k];
    out.push(total);
  }
  return out;
}

// ---------- Shopify orders ----------
// One event per thing that happened to the SKU in a Shopify order: the sale, each fulfilment, each refund line
// (a return when it was restocked), and a cancellation.
export function shopifyEvents(sku, orders) {
  const wanted = String(sku).trim().toUpperCase();
  const matches = (s) => String(s ?? "").trim().toUpperCase() === wanted;
  const events = [];
  for (const o of orders) {
    const lines = (o.lineItems ?? []).filter((l) => matches(l.sku));
    const qty = lines.reduce((n, l) => n + Number(l.quantity ?? 0), 0);
    if (qty === 0) continue;
    const base = { system: "shopify", reference: o.name, url: o.adminUrl ?? null, source: o.sourceName ?? null };
    const where = o.retailLocation ?? (o.sourceName === "pos" ? "POS" : "Online");
    events.push({
      ...base,
      at: o.createdAt,
      kind: "sale",
      qty: -qty,
      location: where,
      note: [o.financialStatus, o.fulfillmentStatus].filter(Boolean).join(" · ").toLowerCase() || null,
    });
    for (const f of o.fulfillments ?? []) {
      const n = (f.lineItems ?? []).filter((l) => matches(l.sku)).reduce((s, l) => s + Number(l.quantity ?? 0), 0);
      if (n === 0) continue;
      events.push({ ...base, at: f.createdAt, kind: "fulfilled", qty: -n, location: f.location ?? where, note: (f.status ?? "").toLowerCase() || null });
    }
    for (const r of o.refunds ?? []) {
      for (const l of r.lineItems ?? []) {
        if (!matches(l.sku)) continue;
        const restocked = Boolean(l.restocked) || ["RETURN", "CANCEL", "LEGACY_RESTOCK"].includes(l.restockType);
        events.push({
          ...base,
          at: r.createdAt,
          kind: restocked ? "return" : "refund",
          qty: restocked ? Number(l.quantity ?? 0) : 0,
          location: l.location ?? where,
          note: restocked ? `restocked (${String(l.restockType ?? "").toLowerCase()})` : "refunded, not restocked",
        });
      }
    }
    if (o.cancelledAt) {
      events.push({ ...base, at: o.cancelledAt, kind: "cancelled", qty: 0, location: where, note: "order cancelled" });
    }
  }
  return events;
}

// Totals for the Shopify side of the summary.
export function summariseShopify(events) {
  const sum = (kind) => events.filter((e) => e.kind === kind).reduce((n, e) => n + Math.abs(e.qty), 0);
  return { sold: sum("sale"), fulfilled: sum("fulfilled"), returned: sum("return"), refundedNotRestocked: events.filter((e) => e.kind === "refund").length, cancelled: events.filter((e) => e.kind === "cancelled").length };
}

// ---------- Timeline ----------
// Rex movements as timeline events. Allocation-only movements are kept (they show an order being placed or
// cancelled) but flagged so the page can hide them.
export function rexEvents(movements, orders = new Map()) {
  return movements.map((m) => {
    const kind = movementKind(m);
    const order = m.reference ? orders.get(m.reference) : null;
    const note = [m.comment, m.origin && m.origin !== "UI" ? m.origin : null, order && `${order.channel ?? "Rex"} order${order.externalId ? ` · Shopify #${order.externalId}` : ""}`]
      .filter(Boolean)
      .join(" · ");
    return {
      system: "rex",
      at: m.at,
      kind,
      qty: Number(m.soh ?? 0),
      available: Number(m.available ?? 0),
      allocated: Number(m.allocated ?? 0),
      location: m.outlet,
      reference: m.reference,
      shopifyOrder: order?.externalId ?? null,
      url: null,
      note: note || null,
      stock: changesStock(m),
    };
  });
}

// Both systems' events in one list, newest first.
export function mergeTimeline(...lists) {
  return lists
    .flat()
    .filter((e) => e && e.at)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.system === "rex" ? -1 : 1));
}

// ---------- Levels ----------
// Current stock in each system. Shopify sells from the inventory Rex pushes to it, so the first comparison is
// Rex "available" against Shopify "available"; on-hand is shown too because Shopify's committed quantity
// sits between the two.
export function compareLevels({ inventory = [], outlets = [], levels = [] }) {
  const outletName = new Map(outlets.map((o) => [o.id, o.name]));
  const rex = inventory
    .map((i) => ({ outletId: i.outletId, outlet: outletName.get(i.outletId) ?? `Outlet ${i.outletId}`, ...i }))
    .filter((i) => i.stockOnHand || i.available || i.allocated || i.transitIn || i.transitOut || i.onOrder || i.faulty)
    .sort((a, b) => a.outlet.localeCompare(b.outlet));
  const sum = (rows, key) => rows.reduce((n, r) => n + Number(r[key] ?? 0), 0);
  const rexTotals = {
    stockOnHand: sum(inventory, "stockOnHand"),
    available: sum(inventory, "available"),
    allocated: sum(inventory, "allocated"),
    transitIn: sum(inventory, "transitIn"),
    transitOut: sum(inventory, "transitOut"),
    onOrder: sum(inventory, "onOrder"),
  };
  const shopifyTotals = {
    available: sum(levels, "available"),
    onHand: sum(levels, "on_hand"),
    committed: sum(levels, "committed"),
    incoming: sum(levels, "incoming"),
  };
  return {
    rex,
    rexTotals,
    shopify: levels,
    shopifyTotals,
    availableDifference: levels.length ? shopifyTotals.available - rexTotals.available : null,
    onHandDifference: levels.length ? shopifyTotals.onHand - rexTotals.stockOnHand : null,
  };
}

// ---------- Report ----------
// The audit as Markdown, for pasting into a chat or a message to the warehouse.
export function reportMarkdown({ sku, product, comparison, rexSummary, shopifySummary, timeline, rexTotal, rexTruncated, shopifyError, shopifyTruncated, generatedAt }) {
  const lines = [];
  const title = product ? `${product.sku} · ${product.description ?? ""}`.trim() : sku;
  lines.push(`# Stock audit: ${title}`);
  lines.push("");
  lines.push(`Generated ${generatedAt ?? new Date().toISOString()} by Motto Mouse from Retail Express and Shopify.`);
  if (product) {
    lines.push(`Style ${product.style ?? "—"} · Box ${product.box ?? "—"} · Size ${product.size ?? "—"} · ${product.colour ?? ""} · Rex product id ${product.id}`.replace(/\s+·\s+$/, ""));
  }
  lines.push("");
  lines.push("## Stock now");
  lines.push("");
  lines.push("| System | Where | On hand | Available | Allocated / committed | In transit in | In transit out |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: |");
  for (const r of comparison.rex) {
    lines.push(`| Rex | ${r.outlet} | ${r.stockOnHand} | ${r.available} | ${r.allocated} | ${r.transitIn} | ${r.transitOut} |`);
  }
  lines.push(`| Rex | **Total** | **${comparison.rexTotals.stockOnHand}** | **${comparison.rexTotals.available}** | ${comparison.rexTotals.allocated} | ${comparison.rexTotals.transitIn} | ${comparison.rexTotals.transitOut} |`);
  if (shopifyError) {
    lines.push(`| Shopify | — | ${shopifyError} | | | | |`);
  } else {
    for (const l of comparison.shopify) {
      lines.push(`| Shopify | ${l.location} | ${l.on_hand ?? "—"} | ${l.available ?? "—"} | ${l.committed ?? "—"} | ${l.incoming ?? "—"} | |`);
    }
    if (comparison.shopify.length) {
      lines.push(`| Shopify | **Total** | **${comparison.shopifyTotals.onHand}** | **${comparison.shopifyTotals.available}** | ${comparison.shopifyTotals.committed} | ${comparison.shopifyTotals.incoming} | |`);
      lines.push("");
      lines.push(`Shopify available minus Rex available: **${signed(comparison.availableDifference)}**. Shopify on hand minus Rex on hand: **${signed(comparison.onHandDifference)}**.`);
    }
  }
  lines.push("");
  lines.push("## Rex movements by outlet");
  lines.push("");
  if (rexSummary.length === 0) lines.push("No stock movements in Rex.");
  else {
    lines.push("| Outlet | Received | Sold | Returned | Transferred in | Transferred out | Adjusted | Net |");
    lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
    for (const r of rexSummary) {
      lines.push(`| ${r.outlet} | ${r.received} | ${r.sold} | ${r.returned} | ${r.transferredIn} | ${r.transferredOut} | ${signed(r.adjusted)} | ${signed(r.net)} |`);
    }
  }
  if (rexTruncated) lines.push(`\nOnly the newest ${timeline.filter((e) => e.system === "rex").length} of ${rexTotal} Rex movements were read.`);
  lines.push("");
  lines.push("## Shopify orders");
  lines.push("");
  if (shopifyError) lines.push(shopifyError);
  else {
    lines.push(`Sold ${shopifySummary.sold} · fulfilled ${shopifySummary.fulfilled} · returned to stock ${shopifySummary.returned} · refunded without restock ${shopifySummary.refundedNotRestocked} · cancelled orders ${shopifySummary.cancelled}.`);
    if (shopifyTruncated) lines.push("Not every order was read; the oldest are missing.");
  }
  lines.push("");
  lines.push("## Timeline (newest first)");
  lines.push("");
  lines.push("| When | System | What | Qty | Where | Reference | Note |");
  lines.push("| --- | --- | --- | ---: | --- | --- | --- |");
  for (const e of timeline) {
    if (e.system === "rex" && !e.stock && e.kind !== "allocation") continue;
    lines.push(`| ${fmtDate(e.at)} | ${e.system === "rex" ? "Rex" : "Shopify"} | ${KIND_LABELS[e.kind] ?? e.kind} | ${e.qty ? signed(e.qty) : ""} | ${e.location ?? ""} | ${e.reference ?? ""} | ${(e.note ?? "").replace(/\|/g, "/")} |`);
  }
  return lines.join("\n");
}

const signed = (n) => (n == null ? "—" : n > 0 ? `+${n}` : String(n));

function fmtDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso ?? "";
  return d.toLocaleString("en-AU", { timeZone: "Australia/Melbourne", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
