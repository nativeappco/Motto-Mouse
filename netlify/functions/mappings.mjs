import { logActivity } from "../lib/activity.mjs";
import { getSession, json } from "../lib/auth.mjs";
import { BOX_TABLE_ID, getSchema } from "../lib/airtable.mjs";
import { groupFields } from "../lib/settings.mjs";
import { getMetafieldDefinitions, scopesMissing, ShopifyNotConfigured } from "../lib/shopify.mjs";
import { NATIVE_FIELDS, metafieldKind } from "../lib/shopify-fields.mjs";
import { RULE_KINDS, definitionsFor, loadMappings, modesFor, resolveTarget, saveMappings, validateMappings } from "../lib/mapping.mjs";
import { describeBuiltins, mappingTargets } from "../lib/builtin-mappings.mjs";
import { describeColours } from "../lib/colours.mjs";
import { extractSources } from "../lib/pdf-extract.mjs";

// Airtable field → Shopify field mappings. GET returns the mappings plus everything the editor needs
// (Airtable fields, native Shopify fields, metafield definitions); PUT replaces the whole list.
export default async (req) => {
  const session = await getSession(req);
  if (!session) return json({ error: "Not signed in" }, 401);

  try {
    const refresh = req.method === "GET" && new URL(req.url).searchParams.has("refresh");
    const body = req.method === "PUT" ? await req.json().catch(() => null) : null;
    // Checked against the mappings being saved, or the ones already saved, so a newly made definition is found.
    const mapped = body ? body.mappings : (await loadMappings()).mappings;
    const [schema, shopify] = await Promise.all([getSchema(refresh), loadDefinitions(refresh, mapped)]);
    const table = schema.get(BOX_TABLE_ID);
    if (!table) return json({ error: "Box table not found in Airtable base" }, 500);

    if (req.method === "PUT") {
      const result = validateMappings(body?.mappings, table, shopify.definitions);
      if (result.error) return json({ error: result.error }, 400);
      await saveMappings(result.mappings, session.u);
      console.log(`[mappings] ${session.u} saved ${result.mappings.length} mappings`);
      await logActivity(session, { area: "mapping", action: "save", summary: `Saved ${result.mappings.length} mapping${result.mappings.length === 1 ? "" : "s"}` });
    } else if (req.method !== "GET") {
      return json({ error: "Method not allowed" }, 405);
    }

    const saved = await loadMappings();
    const missingScopes = shopify.definitions ? await scopesMissing().catch((err) => (console.error("[mappings] access scopes", err), null)) : null;
    const extracts = extractSources(table);
    const fieldIds = new Set([...table.fields.map((f) => f.id), ...extracts.map((s) => s.id)]);

    return json({
      table: table.name,
      updatedAt: saved.updatedAt,
      updatedBy: saved.updatedBy,
      shopify: { connected: Boolean(shopify.definitions), error: shopify.error, missingScopes },
      mappings: saved.mappings.map((m) => ({
        ...m,
        // Flag mappings whose Airtable field or Shopify definition has since been removed.
        sourceMissing: !fieldIds.has(m.sourceFieldId),
        targetMissing: Boolean(shopify.definitions) && mappingTargets(m).some((t) => !resolveTarget(t, shopify.definitions)),
      })),
      sources: [
        ...groupFields(table).map((g) => ({
          name: g.name,
          fields: g.fields.map((f) => ({ id: f.id, name: f.name.trim(), type: f.type, choices: selectChoices(f) })),
        })),
        // Text that Gemini reads out of a PDF attachment, mapped like any other field.
        ...(extracts.length
          ? [{ name: "Read from PDFs", fields: extracts.map((s) => ({ id: s.id, name: `${s.name} (from PDF)`, type: "extract" })) }]
          : []),
      ],
      targets: buildTargets(shopify.definitions),
      // Applied on every sync without being set up here; listed so it's clear what else gets written.
      builtIn: describeBuiltins(saved.mappings, shopify.definitions),
      // The colour filter's standing in Shopify (colours.mjs).
      colours: describeColours(shopify.definitions),
    });
  } catch (err) {
    console.error("[mappings] error", err);
    return json({ error: "Could not load mappings. Check the function logs for details." }, 502);
  }
};

// Shopify being down or unconfigured shouldn't stop native-field mappings from being edited.
async function loadDefinitions(force, mappings) {
  try {
    return { definitions: force ? await getMetafieldDefinitions(true) : await definitionsFor(mappings), error: null };
  } catch (err) {
    if (!(err instanceof ShopifyNotConfigured)) console.error("[mappings] metafield definitions", err);
    return { definitions: null, error: err instanceof ShopifyNotConfigured ? err.message : "Shopify is not reachable" };
  }
}

// The options of a single or multiple select (or a lookup of one), offered when writing a rule's Airtable value.
function selectChoices(field) {
  const choices = field.options?.choices ?? field.options?.result?.options?.choices;
  return Array.isArray(choices) ? choices.map((c) => c.name.trim()).filter(Boolean) : null;
}

function buildTargets(definitions) {
  const native = (owner, name) => ({
    name,
    fields: NATIVE_FIELDS[owner].map((f) => ({
      id: `${owner}:${f.key}`,
      label: f.label,
      kind: f.kind,
      modes: modesFor(f.kind),
      prefixable: Boolean(f.prefixable),
      ruleable: owner === "product" && RULE_KINDS.has(f.kind),
      choices: f.choices ?? null,
    })),
  });
  const metafields = (owner, name) => ({
    name,
    fields: (definitions?.[owner] ?? []).map((d) => {
      const kind = metafieldKind(d.type);
      return {
        id: `${owner}:metafield:${d.namespace}.${d.key}`,
        label: d.name,
        detail: `${d.namespace}.${d.key} · ${d.type}`,
        kind,
        modes: modesFor(kind),
        ruleable: owner === "product" && RULE_KINDS.has(kind),
        choices: d.choices ?? null,
        choiceLabels: d.choiceLabels ?? null,
      };
    }),
  });
  return [
    native("product", "Product fields"),
    metafields("product", "Product metafields"),
    native("variant", "Variant fields (applied to every variant)"),
    metafields("variant", "Variant metafields (applied to every variant)"),
  ];
}

export const config = { path: "/api/mappings" };
