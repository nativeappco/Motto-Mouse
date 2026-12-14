import { getStore } from "@netlify/blobs";
import { graphql } from "./shopify.mjs";

// Related product groups: the colourways of one style, linked by the theme through each product's
// custom.related_product_group, a reference to a `related_product_groups` metaobject that lists the products
// (product_list) under a name (product_name).
//
// Motto made about 255 of these by hand, and many aren't named after the style ("60487A" for the Glow Madrid
// Blogger Shirt), so a group can't be found from its name. Instead Mouse keeps an index of which group the
// products of each style are in, built from the store (by the audit, or at the start of a group re-sync), and a
// new colourway joins the group its style's other products are in. Only a style with no group yet gets a new one.
// A product that's already in a group is never moved: those were curated.

export const GROUP = { type: "related_product_groups", name: "product_name", list: "product_list" };
// The style a product belongs to, as Pelican also groups by it. Falls back to the box's REX Description.
export const MASTER_KEY = "mmm.master_description";

// "Glow Madrid  BLOGGER shirt " and "glow madrid blogger shirt" are one style.
export const groupKey = (s) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

// A name for a new group, from text that's often all capitals in Airtable.
export function groupName(s) {
  const text = String(s ?? "").trim().replace(/\s+/g, " ");
  if (text !== text.toUpperCase() && text !== text.toLowerCase()) return text;
  return text.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
}

// Shopify's handle for a metaobject named `name`.
export const groupHandle = (name) =>
  String(name ?? "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").replace(/^-|-$/g, "");

// ---------- The index ----------
// { groups: { key: { id, handle, name } }, conflicts: [{ key, groups: [handle, …] }], builtAt }
function store() {
  return getStore({ name: "groups", consistency: "strong" });
}
const INDEX_KEY = "index";

let cache = null;
let cachedAt = 0;
export async function loadIndex(force = false) {
  if (!force && cache && Date.now() - cachedAt < 60 * 1000) return cache;
  cache = (await store().get(INDEX_KEY, { type: "json" })) ?? null;
  cachedAt = Date.now();
  return cache;
}

export async function saveIndex(index) {
  await store().setJSON(INDEX_KEY, index);
  cache = index;
  cachedAt = Date.now();
}

// Remembers the group a style went to, so the next colourway synced from the page finds it.
export async function rememberGroup(key, group) {
  const index = (await loadIndex(true)) ?? { groups: {}, conflicts: [], builtAt: null };
  if (index.groups[key]?.id === group.id) return;
  index.groups[key] = group;
  await saveIndex(index);
}

// Builds the index from products as the audit reads them: { master, rex, group: { id, handle, name } }.
// A style whose products are in several groups goes to the one most of them are in, and is reported.
export function buildIndex(products) {
  const votes = new Map(); // key -> Map(group id -> { group, n })
  for (const p of products) {
    const key = groupKey(p.master || p.rex);
    if (!key || !p.group) continue;
    if (!votes.has(key)) votes.set(key, new Map());
    const v = votes.get(key);
    v.set(p.group.id, { group: p.group, n: (v.get(p.group.id)?.n ?? 0) + 1 });
  }
  const groups = {};
  const conflicts = [];
  for (const [key, v] of votes) {
    const ranked = [...v.values()].sort((a, b) => b.n - a.n);
    groups[key] = ranked[0].group;
    if (ranked.length > 1) conflicts.push({ key, groups: ranked.map((r) => `${r.group.name} (${r.n})`) });
  }
  return { groups, conflicts, builtAt: new Date().toISOString() };
}

// The fields the audit reads for the index, and what it makes of one product.
export const INDEX_FIELDS = `
  master: metafield(namespace: "mmm", key: "master_description") { value }
  identity: metafield(namespace: "mmm", key: "source_identity") { value }
  relatedGroup: metafield(namespace: "custom", key: "related_product_group") { reference { ... on Metaobject { id handle displayName } } }`;

export function indexEntry(node) {
  let rex = null;
  try {
    rex = JSON.parse(node.identity?.value ?? "null")?.["REX Description"] ?? null;
  } catch {
    // Not JSON: no REX Description to go on.
  }
  const ref = node.relatedGroup?.reference;
  return { master: node.master?.value ?? null, rex, group: ref ? { id: ref.id, handle: ref.handle, name: ref.displayName } : null };
}

// ---------- Finding a style's group ----------
// Where a product of style `key` goes: { group (an existing { id, handle, name }) | null, name, handle, from }
// or { error } when Mouse can't tell yet.
export async function findGroup(keyText) {
  const key = groupKey(keyText);
  const index = await loadIndex();
  if (!index) return { error: "Run the audit in Bulk jobs (Shopify menu) first, so Mouse knows Motto's existing groups" };
  if (index.groups[key]) return { group: index.groups[key], from: "index" };
  const name = groupName(keyText);
  const handle = groupHandle(name);
  // A group made since the index was built, or one named after the style.
  const data = await graphql(
    `query Group($handle: MetaobjectHandleInput!) { metaobjectByHandle(handle: $handle) { id handle displayName } }`,
    { handle: { type: GROUP.type, handle } }
  );
  const found = data.metaobjectByHandle;
  if (found) return { group: { id: found.id, handle: found.handle, name: found.displayName }, from: "handle" };
  return { group: null, name, handle, from: "new" };
}

// ---------- Writing ----------
// Adds the product to the group (making the group if it's new, published so the theme can read it) and points
// the product at it. Returns a list of { message } errors, empty when it's all saved.
export async function joinGroup(change) {
  const { ownerId } = change;
  const { handle, name } = change.group;
  const current = await graphql(
    `query Group($handle: MetaobjectHandleInput!) { metaobjectByHandle(handle: $handle) { id list: field(key: "${GROUP.list}") { value } } }`,
    { handle: { type: GROUP.type, handle } }
  );
  const existing = current.metaobjectByHandle;
  let list = [];
  try {
    list = JSON.parse(existing?.list?.value ?? "[]");
  } catch {
    list = [];
  }
  if (!list.includes(ownerId)) list.push(ownerId);

  const fields = [{ key: GROUP.list, value: JSON.stringify(list) }];
  // An existing group keeps the name Motto gave it.
  if (!existing) fields.unshift({ key: GROUP.name, value: name });
  const upsert = await graphql(
    `mutation Join($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
      metaobjectUpsert(handle: $handle, metaobject: $metaobject) { metaobject { id handle displayName } userErrors { field message code } }
    }`,
    { handle: { type: GROUP.type, handle }, metaobject: { fields, capabilities: { publishable: { status: "ACTIVE" } } } }
  );
  if (upsert.metaobjectUpsert.userErrors.length) return upsert.metaobjectUpsert.userErrors;
  const group = upsert.metaobjectUpsert.metaobject;

  const set = await graphql(
    `mutation Point($metafields: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $metafields) { userErrors { field message code } } }`,
    { metafields: [{ ownerId, namespace: change.namespace, key: change.key, type: "metaobject_reference", value: group.id }] }
  );
  if (set.metafieldsSet.userErrors.length) return set.metafieldsSet.userErrors;
  await rememberGroup(change.group.key, { id: group.id, handle: group.handle, name: group.displayName });
  return [];
}
