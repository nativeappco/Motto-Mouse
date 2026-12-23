import { createHash } from "node:crypto";
import { COLOUR_METAOBJECT, filterColoursFor } from "./colours.mjs";
import { applyMode, coerce, flatten, jsonValue, parseTarget, resolveTarget, unknownChoices, withPrefix } from "./mapping.mjs";
import { nativeField } from "./shopify-fields.mjs";

// Works out what a sync would change: applies the saved mappings to an Airtable record and compares the
// result with what the Shopify product holds now. Nothing here talks to Shopify or Airtable.

// Metafield types the value rules in mapping.mjs can produce. Others (dates, references, rich text) are skipped.
const METAFIELD_TYPES = new Set([
  "json",
  "single_line_text_field",
  "multi_line_text_field",
  "url",
  "color",
  "number_integer",
  "number_decimal",
  "boolean",
  "money",
  "list.single_line_text_field",
  "list.metaobject_reference",
]);

// The metafields ("namespace.key") the mappings write to, so only those are fetched from Shopify.
export function mappedKeys(mappings) {
  const keys = new Set();
  const variantKeys = new Set();
  for (const m of mappings) {
    const t = parseTarget(m.target);
    if (t?.type === "metafield") (t.owner === "variant" ? variantKeys : keys).add(`${t.namespace}.${t.key}`);
  }
  return { keys: [...keys], variantKeys: [...variantKeys] };
}

// ---------- Values ----------
// Shopify's current value in the same shape coerce() produces, so the two can be compared.
function current(subject, target) {
  if (target.type === "metafield") {
    const raw = subject.metafields[`${target.namespace}.${target.key}`]?.value;
    if (raw == null) return null;
    try {
      // Entries are stored by id and shown (and matched by rules) by handle; one Mouse can't name stays an id.
      if (target.kind === "reference-list") {
        const handles = new Map(Object.entries(target.references ?? {}).map(([h, id]) => [id, h]));
        return JSON.parse(raw).map((id) => handles.get(id) ?? id);
      }
      if (target.kind === "list" || target.kind === "json") return JSON.parse(raw);
      if (target.kind === "money") return Number(JSON.parse(raw).amount).toFixed(2);
    } catch {
      return null;
    }
    if (target.kind === "number") return Number(raw);
    if (target.kind === "boolean") return raw === "true";
    return raw;
  }
  const v = subject.values[target.key];
  if (v == null) return null;
  if (target.kind === "money") return Number(v).toFixed(2);
  if (target.kind === "number") return Number(v);
  return v;
}

// A reason the incoming value can't be written to this target, or null if it can.
function rejected(target, value) {
  if (target.metafieldType === "number_integer" && !Number.isInteger(value)) return "Shopify needs a whole number here";
  if (target.key === "countryCodeOfOrigin" && !/^[A-Z]{2}$/.test(value)) return "Shopify needs a 2-letter country code here";
  return null;
}

// The string metafieldsSet expects for a value.
function serialise(value, target, currency) {
  const type = target.metafieldType;
  if (target.kind === "reference-list") return JSON.stringify(value.map((v) => target.references?.[v] ?? v));
  if (type.startsWith("list.") || type === "json") return JSON.stringify(value);
  if (type === "money") return JSON.stringify({ amount: value, currency_code: currency });
  return String(value);
}

function display(value) {
  if (value == null || value === "" || (Array.isArray(value) && value.length === 0)) return null;
  const s = Array.isArray(value)
    ? value.join(", ")
    : typeof value === "boolean"
      ? (value ? "Yes" : "No")
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  return s.length > 400 ? `${s.slice(0, 400)}…` : s;
}

const distinct = (values) => [...new Set(values.map((v) => v ?? ""))].map((v) => v || null);

// The object a JSON metafield gets from its mapped sources, plus why any of them were left out.
function combine(sources) {
  const object = {};
  const reasons = [];
  for (const source of sources) {
    if (!source) {
      reasons.push("The Airtable field no longer exists");
      continue;
    }
    const value = jsonValue(source.value);
    if (value !== undefined) object[source.name] = value;
    else if (source.emptyReason) reasons.push(source.emptyReason);
  }
  return { object, reasons };
}

// A `whole` JSON metafield's object: the source's value as it is (garment measurements), not keyed by name.
function wholeObject(source) {
  if (!source) return { object: {}, reasons: ["The Airtable field no longer exists"] };
  const v = source.value;
  if (v && typeof v === "object" && !Array.isArray(v)) return { object: v, reasons: [] };
  return { object: {}, reasons: [source.emptyReason ?? "Nothing to write"] };
}

// The related product group row (see groups.mjs). `group` is what box-sync.mjs found for the product's style:
// { key, from (the field it came from), group (an existing one) | name and handle (a new one) | error }.
// A product already in a group stays in it.
function groupRow(row, group, product, target, targetId) {
  const ref = product.metafields[`${target.namespace}.${target.key}`]?.reference ?? null;
  const base = { ...row, sources: [group?.from ?? "Master Product Title or REX Description"], current: ref ? [ref.displayName] : [], next: [], changing: 0, of: 1 };
  const skip = (reason) => ({ row: { ...base, action: "skip", reason } });
  if (ref) {
    if (group?.group && group.group.id === ref.id) return { row: { ...base, action: "unchanged", reason: null } };
    return skip(`Already in the group “${ref.displayName}”, which Mouse leaves alone`);
  }
  if (!group) return skip("The product has no Master Product Title, and the box no REX Description");
  if (group.error) return skip(group.error);
  const to = group.group ?? { id: null, handle: group.handle, name: group.name };
  const after = group.group ? to.name : `${to.name} (a new group)`;
  return {
    row: { ...base, action: "set", reason: null, next: [after], changing: 1 },
    change: {
      target: targetId,
      owner: "product",
      ownerId: product.id,
      type: "group",
      namespace: target.namespace,
      key: target.key,
      group: { key: group.key, id: to.id, handle: to.handle, name: to.name },
      value: to.handle,
      before: null,
      after,
    },
  };
}

// ---------- Preview ----------
// Returns { rows, changes, changeCount, fingerprint }.
// rows are for showing to the user (one per Shopify field); changes are what applyChanges (shopify-products.mjs) writes.
// `colourAdditions` are the colour names added to Motto's colour sheet in Mouse (colour-additions.mjs).
export function buildPreview(record, product, mappings, definitions, { colourAdditions = {} } = {}) {
  const byTarget = new Map();
  for (const m of mappings) {
    if (!byTarget.has(m.target)) byTarget.set(m.target, []);
    byTarget.get(m.target).push(m);
  }

  const rows = [];
  const changes = [];
  for (const [targetId, group] of byTarget) {
    const target = resolveTarget(targetId, definitions);
    const sources = group.map((m) => record.fields.find((f) => f.id === m.sourceFieldId));
    // Set on mappings that come from builtin-mappings.mjs, which need a definition of a known type.
    const builtin = group[0].builtin;
    const row = {
      target: targetId,
      label: target?.label ?? builtin?.name ?? targetId,
      owner: parseTarget(targetId)?.owner ?? "product",
      sources: sources.map((s) => s?.name ?? "Missing Airtable field"),
      modes: group.map((m) => m.mode),
    };
    const skip = (reason) => rows.push({ ...row, action: "skip", reason, current: [], next: [], changing: 0 });

    if (!target) {
      const t = parseTarget(targetId);
      skip(builtin ? `Create the metafield definition ${t.namespace}.${t.key} (${builtin.type}) in Shopify` : "This Shopify field no longer exists");
      continue;
    }
    if (builtin && target.metafieldType !== builtin.type) {
      skip(`${target.namespace}.${target.key} is a ${target.metafieldType} metafield in Shopify, and has to be ${builtin.type}`);
      continue;
    }
    if (builtin?.group) {
      const result = groupRow(row, record.group, product, target, targetId);
      rows.push(result.row);
      if (result.change) changes.push(result.change);
      continue;
    }
    if (target.kind === "reference-list" && !target.references) {
      skip("Mouse can't read the entries this metafield takes yet: reconnect Shopify with the metaobject scopes, then refresh");
      continue;
    }
    if (target.type === "metafield" && !METAFIELD_TYPES.has(target.metafieldType)) {
      skip(`Metafield type “${target.metafieldType}” isn't supported yet`);
      continue;
    }

    // A JSON metafield holds its Airtable fields as one object, keyed by field name. Empty ones are left out.
    // A `whole` one (garment measurements) holds its one source's object as it is.
    const whole = builtin?.whole && target.kind === "json";
    const combined = target.kind === "json" ? (whole ? wholeObject(sources[0]) : combine(sources)) : null;
    if (combined && !whole) row.combined = { included: Object.keys(combined.object).length, of: group.length };

    const path = target.type === "native" ? nativeField(target.owner, target.key).path : null;
    const subjects = target.owner === "variant" ? product.variants : [product];
    const outcomes = subjects.map((subject) => {
      const before = current(subject, target);
      let value = before;
      let changed = false;
      const reasons = [];
      if (combined) {
        const result = applyMode(group[0].mode, "json", before, combined.object);
        if (result.action !== "set") {
          const empty = Object.keys(combined.object).length === 0;
          return { before, after: before, action: result.action, reason: empty ? combined.reasons[0] ?? "The Airtable fields are empty" : result.reason };
        }
        value = result.value;
        changed = true;
      } else {
        // Several Airtable fields can feed any other Shopify field (all in merge mode), so apply them in turn.
        group.forEach((m, i) => {
          if (!sources[i]) return reasons.push("The Airtable field no longer exists");
          // Rules give every value they found; a field that holds one value takes the first rule's.
          let raw = m.rules && target.kind !== "list" ? sources[i].value?.[0] ?? null : sources[i].value;
          // The colour filter takes filter colours, not colour names: "CHOC/PINK" goes in as Brown and Pink.
          // Rules name the filter colours themselves.
          if (target.metaobjectType === COLOUR_METAOBJECT && !m.rules) {
            const names = flatten(raw);
            const { colours, found } = filterColoursFor(names, colourAdditions);
            const unknown = found.filter((f) => !f.colours.length).map((f) => f.name);
            if (names.length && !colours.length) return reasons.push(`No filter colour for “${unknown[0]}”: add it to the colour sheet on the Mapping page`);
            raw = colours;
          }
          let incoming = withPrefix(coerce(raw, target.kind, target.choices), m.prefix);
          if (incoming == null && sources[i].emptyReason) return reasons.push(sources[i].emptyReason);
          // Values that aren't among the metafield's choices are left out; say so when that leaves nothing.
          const unknown = incoming == null ? unknownChoices(sources[i].value, target.kind, target.choices) : [];
          if (unknown.length) return reasons.push(`“${unknown[0]}” isn't one of this metafield's choices`);
          if (incoming != null && target.key === "countryCodeOfOrigin") incoming = incoming.toUpperCase();
          const problem = incoming == null ? null : rejected(target, incoming);
          if (problem) return reasons.push(problem);
          // A rule's own values (bundle templates) can replace each other or the default, and nothing else.
          if (incoming != null && m.replaces && value != null && value !== "" && !m.replaces.includes(value)) {
            return reasons.push(`Already set to “${value}” in Shopify, which Mouse leaves alone`);
          }
          // Rules only ever add metaobject entries (badges), like tags. The colour filter is the one list of
          // entries written in full: it holds exactly the colourway's filter colours.
          const kind = target.kind === "reference-list" ? "list" : target.kind;
          const mode = target.kind === "reference-list" && !m.builtin?.colours ? "merge" : m.mode;
          const result = applyMode(mode, kind, value, incoming);
          if (result.action === "set") {
            value = result.value;
            changed = true;
          } else if (result.action === "skip") {
            reasons.push(result.reason);
          }
        });
      }
      if (!changed) return { before, after: before, action: reasons.length === group.length ? "skip" : "unchanged", reason: reasons[0] };

      changes.push({
        target: targetId,
        owner: target.owner,
        ownerId: subject.id,
        type: target.type,
        ...(target.type === "native"
          ? { path, value }
          : {
              namespace: target.namespace,
              key: target.key,
              metafieldType: target.metafieldType,
              value: serialise(value, target, product.currency),
            }),
        before: display(before),
        after: display(value),
      });
      return { before, after: value, action: "set" };
    });

    const changing = outcomes.filter((o) => o.action === "set").length;
    const action = changing ? "set" : outcomes.length && outcomes.every((o) => o.action === "skip") ? "skip" : "unchanged";
    rows.push({
      ...row,
      action,
      reason: action === "skip" ? outcomes[0].reason : null,
      // Variants can each hold a different value, so these are lists of the distinct values.
      current: distinct(outcomes.map((o) => display(o.before))),
      next: action === "set" ? distinct(outcomes.filter((o) => o.action === "set").map((o) => display(o.after))) : [],
      changing,
      of: outcomes.length,
    });
  }

  return {
    rows,
    changes,
    changeCount: rows.filter((r) => r.action === "set").length,
    // Identifies exactly what would be written, so an update can be refused if things moved since the preview.
    fingerprint: createHash("sha256")
      .update(JSON.stringify([product.id, changes.map((c) => [c.ownerId, c.target, c.value])]))
      .digest("hex"),
  };
}
