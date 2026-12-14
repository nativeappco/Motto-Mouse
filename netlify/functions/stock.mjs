import { logActivity } from "../lib/activity.mjs";
// Stock audit API.
//   GET /api/stock?q=9166_        every Rex product (size) matching a SKU, style code, box number or barcode
//   GET /api/stock?sku=9166_8     one SKU's stock and history in Rex and Shopify, merged into a timeline
import { getSession, json } from "../lib/auth.mjs";
import { TERM, audit } from "../lib/audit.mjs";
import { RexNotConfigured, findProducts } from "../lib/rex.mjs";

export default async (req) => {
  const session = await getSession(req);
  if (!session) return json({ error: "Not signed in" }, 401);
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const url = new URL(req.url);
  const sku = (url.searchParams.get("sku") || "").trim();
  const q = (url.searchParams.get("q") || "").trim();
  const term = sku || q;
  if (!term) return json({ error: "Enter a SKU, style code or box number" }, 400);
  if (!TERM.test(term)) return json({ error: "Use letters, numbers, spaces, _ - # / . only" }, 400);

  try {
    if (sku) {
      const result = await audit(sku.toUpperCase());
      await logActivity(session, { area: "stock", action: "audit", subject: sku.toUpperCase(), summary: `Audited stock for ${sku.toUpperCase()}` });
      return json(result);
    }
    const products = await findProducts(q.toUpperCase().replace(/^#/, ""));
    console.log(`[stock] q="${q}" products=${products.length}`);
    await logActivity(session, { area: "stock", action: "search", subject: q.toUpperCase(), summary: `Searched stock for ${q.toUpperCase()} (${products.length} found)` });
    return json({ query: q.toUpperCase(), products });
  } catch (err) {
    if (err instanceof RexNotConfigured) return json({ error: err.message }, 503);
    console.error("[stock] error", err);
    return json({ error: `Stock lookup failed: ${err.message}` }, 502);
  }
};

export const config = { path: "/api/stock" };
