// Shopify Admin GraphQL client.
// Auth: either a static Admin API token (SHOPIFY_ADMIN_TOKEN), or the token saved when the app was
// connected to the store through /api/shopify/connect (see shopify-auth.mjs).
import { ShopifyNotConfigured, accessToken, missingScopes, shopDomain } from "./shopify-auth.mjs";

export { ShopifyNotConfigured };

export const API_VERSION = process.env.SHOPIFY_API_VERSION || "2026-07";

export async function graphql(query, variables = {}, attempt = 0, retriedAuth = false) {
  const res = await fetch(`https://${shopDomain()}/admin/api/${API_VERSION}/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": await accessToken({ force: retriedAuth }),
    },
    body: JSON.stringify({ query, variables }),
  });
  if (res.status === 401) {
    // The token was revoked or ran out early: fetch a current one and try once more before giving up.
    if (!retriedAuth) return graphql(query, variables, attempt, true);
    throw new ShopifyNotConfigured("Shopify rejected the saved token, so the app needs to be connected again");
  }
  if (!res.ok) throw new Error(`Shopify ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = await res.json();

  if (body.errors?.length) {
    const throttled = body.errors.some((e) => e.extensions?.code === "THROTTLED");
    if (throttled && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      return graphql(query, variables, attempt + 1);
    }
    throw new Error(`Shopify GraphQL: ${body.errors.map((e) => e.message).join("; ").slice(0, 300)}`);
  }
  return body.data;
}

// The scopes Mouse needs that its Shopify connection lacks, as Shopify reports them (so this also covers a token
// set in SHOPIFY_ADMIN_TOKEN). A reconnect only grants what the app version in the Dev Dashboard has.
export async function scopesMissing() {
  const data = await graphql(`{ currentAppInstallation { accessScopes { handle } } }`);
  return missingScopes(data.currentAppInstallation.accessScopes.map((s) => s.handle));
}

// ---------- Metafield definitions ----------
export const OWNER_TYPES = { product: "PRODUCT", variant: "PRODUCTVARIANT" };

const DEFINITIONS_QUERY = `
  query Definitions($ownerType: MetafieldOwnerType!, $after: String) {
    metafieldDefinitions(ownerType: $ownerType, first: 250, after: $after, sortKey: NAME) {
      nodes {
        id
        name
        namespace
        key
        description
        type { name category }
        validations { name value }
      }
      pageInfo { hasNextPage endCursor }
    }
  }`;

async function fetchDefinitions(ownerType) {
  const out = [];
  let after = null;
  do {
    const data = await graphql(DEFINITIONS_QUERY, { ownerType, after });
    const page = data.metafieldDefinitions;
    out.push(...page.nodes);
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  const defs = out.map((d) => ({
    id: d.id,
    name: d.name,
    namespace: d.namespace,
    key: d.key,
    description: d.description || null,
    type: d.type.name,
    category: d.type.category,
    // "choices" validation holds the allowed values for a text metafield with a preset list.
    choices: parseChoices(d.validations),
  }));
  // A list of metaobject references (e.g. product badges) can be written to by rules, which name an entry by
  // its handle; its entries stand in as the choices.
  await Promise.all(
    out.map(async (d, i) => {
      if (d.type.name !== "list.metaobject_reference") return;
      const definitionId = d.validations?.find((v) => v.name === "metaobject_definition_id")?.value;
      if (definitionId) Object.assign(defs[i], await metaobjectChoices(definitionId));
    })
  );
  return defs;
}

// The entries of a metaobject definition as { choices (handles), choiceLabels, references: { handle: id } }.
// Needs the read_metaobject_definitions and read_metaobjects scopes; without them the field just has no choices.
async function metaobjectChoices(definitionId) {
  try {
    const data = await graphql(
      `query Entries($id: ID!) { metaobjectDefinition(id: $id) { type metaobjects(first: 250) { nodes { id handle displayName } } } }`,
      { id: definitionId }
    );
    const nodes = data.metaobjectDefinition?.metaobjects.nodes ?? [];
    // No entries back means Mouse can't see them (or there are none): with no entries to match against, a value
    // would go to Shopify as plain text and be refused, so the field is treated as unreadable instead.
    if (nodes.length === 0) {
      console.error(`[shopify] metaobject entries for ${definitionId}: none returned`);
      return { metaobjectType: data.metaobjectDefinition?.type ?? null, choices: null, references: null, referenceError: "Shopify returned no entries for this metafield" };
    }
    return {
      metaobjectType: data.metaobjectDefinition?.type ?? null,
      choices: nodes.map((n) => n.handle),
      choiceLabels: Object.fromEntries(nodes.map((n) => [n.handle, n.displayName])),
      references: Object.fromEntries(nodes.map((n) => [n.handle, n.id])),
    };
  } catch (err) {
    console.error(`[shopify] metaobject entries for ${definitionId}`, err.message);
    return { metaobjectType: null, choices: null, references: null, referenceError: "Mouse can't read metaobjects yet (reconnect Shopify with the metaobject scopes)" };
  }
}

function parseChoices(validations) {
  const v = validations?.find((x) => x.name === "choices");
  if (!v) return null;
  try {
    return JSON.parse(v.value);
  } catch {
    return null;
  }
}

// Definitions rarely change; cache per warm function instance.
let definitionsCache = null;
let definitionsFetchedAt = 0;
export async function getMetafieldDefinitions(force = false) {
  if (!force && definitionsCache && Date.now() - definitionsFetchedAt < 10 * 60 * 1000) return definitionsCache;
  const [product, variant] = await Promise.all([
    fetchDefinitions(OWNER_TYPES.product),
    fetchDefinitions(OWNER_TYPES.variant),
  ]);
  definitionsCache = { product, variant, fetchedAt: new Date().toISOString() };
  definitionsFetchedAt = Date.now();
  return definitionsCache;
}
