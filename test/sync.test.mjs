import assert from "node:assert/strict";
import { test } from "node:test";
import { boxKeys, colourScore, normaliseColour, pickAuto, rankCandidates } from "../netlify/lib/shopify-match.mjs";
import { coerce, definitionsFor, jsonValue, matchChoices, validateMappings } from "../netlify/lib/mapping.mjs";
import {
  addFirstOfFields,
  addRuleFields,
  BUILTINS,
  builtinMappings,
  builtinTarget,
  describeBuiltins,
  ruleMappings,
  withBuiltins,
} from "../netlify/lib/builtin-mappings.mjs";
import { buildIndex, groupHandle, groupKey, groupName, indexEntry } from "../netlify/lib/groups.mjs";
import { colourwayKey, GROUP_TARGET, groupMappings, metafieldItems, migrateValues, migrationTable, newReport, note, reportCsv, splitItems } from "../netlify/lib/backfill.mjs";
import { garmentMeasurements, measurementLines } from "../netlify/lib/measurements.mjs";
import { EXTRACTS, extractSources, firstPdf, promptHash, sectionText, sourceText } from "../netlify/lib/pdf-extract.mjs";
import { applyChanges, buildRequests, skuMatches } from "../netlify/lib/shopify-products.mjs";
import { buildPreview, mappedKeys } from "../netlify/lib/sync.mjs";
import { missingScopes } from "../netlify/lib/shopify-auth.mjs";
import { describeColours, FILTER_HANDLES, FILTERS, filterColours } from "../netlify/lib/colours.mjs";
import { TABLE } from "../netlify/lib/colour-table.mjs";

test("an Airtable SKU matches every size of that product and nothing else", () => {
  for (const value of ["9166_", "9166", " 9166_ "]) {
    assert.equal(skuMatches("9166_8", value), true);
    assert.equal(skuMatches("9166_10", value), true);
    assert.equal(skuMatches("91667_8", value), false);
    assert.equal(skuMatches("9167_8", value), false);
    assert.equal(skuMatches(null, value), false);
  }
  assert.equal(skuMatches("9166_8", "9166_8"), true);
  assert.equal(skuMatches("9166_8", "_"), false);
});

const candidate = (title, ...colours) => ({ id: title, title, colours });

test("colours are compared without case, punctuation or Pantone codes", () => {
  assert.equal(normaliseColour(" Earthy Brown 19-0912 "), "EARTHY BROWN");
  assert.equal(normaliseColour("IVORY/BLACK"), "IVORY BLACK");
  assert.equal(colourScore("black", ["BLACK"]), 3);
  assert.equal(colourScore("CHOC", ["CHOCOLATE"]), 2);
  assert.equal(colourScore("IVORY/BLACK", ["IVORY STRIPE"]), 1);
  assert.equal(colourScore("COBALT", ["KHAKI"]), 0);
  assert.equal(colourScore("", ["BLACK"]), 0);
});

test("a product is only picked automatically on one exact colour match", () => {
  const products = [candidate("Khaki", "KHAKI"), candidate("Black", "BLACK"), candidate("Chocolate", "CHOCOLATE")];
  assert.equal(pickAuto("BLACK", products)?.title, "Black");
  assert.equal(pickAuto("CHOC", products), null);
  assert.equal(pickAuto("BLACK", [...products, candidate("Black again", "BLACK")]), null);
  assert.deepEqual(rankCandidates("CHOC", products).map((c) => c.title), ["Chocolate", "Black", "Khaki"]);
});

test("box values come from the record's fields, whatever shape Airtable gives them", () => {
  const record = {
    fields: [
      { name: "BOX#", value: "B6781 " },
      { name: "PATTERN#", value: ["10511"] },
      { name: "COLOURWAY", value: [{ linkId: "rec1", name: "CHOC" }] },
      { name: "SKU", value: null },
    ],
  };
  assert.deepEqual(boxKeys(record), { box: "B6781", sku: "", pattern: "10511", colourway: "CHOC" });
});

const definitions = {
  product: [
    { namespace: "custom", key: "stretch", name: "Stretch", type: "multi_line_text_field", choices: null },
    { namespace: "custom", key: "colour", name: "Colour", type: "list.metaobject_reference", choices: null },
  ],
  variant: [],
};
const record = {
  fields: [
    { id: "fldTags", name: "Sub-Category", value: ["Wrap", "Cami"] },
    { id: "fldRange", name: "Range Tag", value: "tops" },
    { id: "fldStretch", name: "Stretch Rating", value: "High stretch" },
    { id: "fldPrice", name: "Confirmed RRP", value: 99.95 },
    { id: "fldEmpty", name: "Handfeel", value: null },
  ],
};
const product = () => ({
  id: "gid://shopify/Product/1",
  currency: "AUD",
  values: { title: "Chocolate Tencel Liv Top", tags: ["tops", "lmtbyb"], vendor: "10511" },
  metafields: { "custom.stretch": { type: "multi_line_text_field", value: "Old text" } },
  variants: [
    { id: "gid://shopify/ProductVariant/1", values: { price: "99.95" }, metafields: {} },
    { id: "gid://shopify/ProductVariant/2", values: { price: "89.95" }, metafields: {} },
  ],
});
const mapping = (sourceFieldId, target, mode) => ({ id: `${sourceFieldId}-${target}`, sourceFieldId, target, mode });

test("merge mappings to the same field are applied one after another", () => {
  const { rows, changes } = buildPreview(
    record,
    product(),
    [mapping("fldTags", "product:tags", "merge"), mapping("fldRange", "product:tags", "merge")],
    definitions
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].action, "set");
  assert.deepEqual(changes[0].value, ["tops", "lmtbyb", "Wrap", "Cami"]);
  assert.equal(changes[0].path, "tags");
});

test("a tag mapping's prefix goes in front of each tag it adds, and only its own", () => {
  const prefixed = { ...mapping("fldTags", "product:tags", "merge"), prefix: "ReviewGroup: " };
  const { changes } = buildPreview(record, product(), [prefixed, mapping("fldRange", "product:tags", "merge")], definitions);
  assert.deepEqual(changes[0].value, ["tops", "lmtbyb", "ReviewGroup: Wrap", "ReviewGroup: Cami"]);

  // Syncing again adds nothing once the product has the prefixed tags.
  const synced = product();
  synced.values.tags = changes[0].value;
  assert.equal(buildPreview(record, synced, [prefixed], definitions).changes.length, 0);
});

test("replace, new and empty values behave as the modes describe", () => {
  const { rows, changes } = buildPreview(
    record,
    product(),
    [
      mapping("fldStretch", "product:metafield:custom.stretch", "replace"),
      mapping("fldStretch", "product:vendor", "new"),
      mapping("fldEmpty", "product:title", "replace"),
    ],
    definitions
  );
  const byTarget = Object.fromEntries(rows.map((r) => [r.target, r]));
  assert.equal(byTarget["product:metafield:custom.stretch"].action, "set");
  assert.deepEqual(byTarget["product:metafield:custom.stretch"].current, ["Old text"]);
  assert.equal(byTarget["product:vendor"].action, "skip");
  assert.equal(byTarget["product:title"].action, "skip");
  assert.equal(changes.length, 1);
  assert.deepEqual(
    { type: changes[0].type, namespace: changes[0].namespace, key: changes[0].key, value: changes[0].value },
    { type: "metafield", namespace: "custom", key: "stretch", value: "High stretch" }
  );
});

test("variant fields only change on the variants that differ", () => {
  const { rows, changes } = buildPreview(record, product(), [mapping("fldPrice", "variant:price", "replace")], definitions);
  assert.equal(rows[0].changing, 1);
  assert.equal(rows[0].of, 2);
  assert.deepEqual(rows[0].current, ["99.95", "89.95"]);
  assert.deepEqual(rows[0].next, ["99.95"]);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].ownerId, "gid://shopify/ProductVariant/2");
});

test("metafield types that can't be written are skipped with a reason", () => {
  const { rows, changes } = buildPreview(record, product(), [mapping("fldRange", "product:metafield:custom.colour", "replace")], definitions);
  assert.equal(rows[0].action, "skip");
  assert.match(rows[0].reason, /can't read the entries/);
  assert.equal(changes.length, 0);
});

test("the fingerprint changes when what would be written changes", () => {
  const mappings = [mapping("fldTags", "product:tags", "merge")];
  const a = buildPreview(record, product(), mappings, definitions);
  const b = buildPreview(record, product(), mappings, definitions);
  const changed = product();
  changed.values.tags = ["tops"];
  const c = buildPreview(record, changed, mappings, definitions);
  assert.equal(a.fingerprint, b.fingerprint);
  assert.notEqual(a.fingerprint, c.fingerprint);
});

test("only mapped metafields are requested from Shopify", () => {
  assert.deepEqual(
    mappedKeys([
      mapping("a", "product:metafield:custom.stretch", "replace"),
      mapping("b", "variant:metafield:custom.size", "new"),
      mapping("c", "product:title", "replace"),
    ]),
    { keys: ["custom.stretch"], variantKeys: ["custom.size"] }
  );
});

const PRODUCT = "gid://shopify/Product/1";
const variantId = (n) => `gid://shopify/ProductVariant/${n}`;
const metafield = (n) => ({ type: "metafield", owner: "product", ownerId: PRODUCT, namespace: "custom", key: `k${n}`, metafieldType: "single_line_text_field", value: `v${n}` });
const sampleChanges = () => [
  { type: "native", owner: "product", ownerId: PRODUCT, path: "tags", value: ["tops", "Wrap"] },
  { type: "native", owner: "product", ownerId: PRODUCT, path: "seo.title", value: "Wrap Cami" },
  { type: "native", owner: "variant", ownerId: variantId(1), path: "price", value: "99.95" },
  { type: "native", owner: "variant", ownerId: variantId(1), path: "inventoryItem.measurement.weight.value", value: 0.2 },
  { type: "native", owner: "variant", ownerId: variantId(2), path: "price", value: "99.95" },
  ...Array.from({ length: 30 }, (_, i) => metafield(i)),
];

test("changes are grouped into one request per kind, with metafields in batches of 25", () => {
  const requests = buildRequests(PRODUCT, sampleChanges());
  assert.deepEqual(requests.map((r) => r.name), ["productUpdate", "productVariantsBulkUpdate", "metafieldsSet", "metafieldsSet"]);
  assert.deepEqual(requests[0].variables, { product: { id: PRODUCT, tags: ["tops", "Wrap"], seo: { title: "Wrap Cami" } } });
  assert.deepEqual(requests[1].variables.variants, [
    { id: variantId(1), price: "99.95", inventoryItem: { measurement: { weight: { value: 0.2, unit: "KILOGRAMS" } } } },
    { id: variantId(2), price: "99.95" },
  ]);
  assert.deepEqual(requests.slice(2).map((r) => r.variables.metafields.length), [25, 5]);
  assert.deepEqual(requests[2].variables.metafields[0], { ownerId: PRODUCT, namespace: "custom", key: "k0", type: "single_line_text_field", value: "v0" });
});

test("a dry run reports every request without contacting Shopify", async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new Error("no network in tests");
  };
  try {
    const changes = sampleChanges();
    const { results, requests } = await applyChanges(PRODUCT, changes, { dryRun: true });
    assert.equal(calls, 0);
    assert.equal(requests.length, 4);
    assert.deepEqual(Object.keys(requests[0]), ["name", "variables"]);
    assert.equal(results.size, changes.length);
    assert.ok([...results.values()].every((error) => error === null));
  } finally {
    globalThis.fetch = realFetch;
  }
});

// ---------- JSON metafields ----------
const jsonDefinitions = {
  product: [
    ...definitions.product,
    { namespace: "custom", key: "airtable_data", name: "Airtable Data", type: "json", choices: null },
    { namespace: "custom", key: "tech_pack", name: "Tech Pack", type: "multi_line_text_field", choices: null },
  ],
  variant: [],
};
const AIRTABLE_DATA = "product:metafield:custom.airtable_data";
const jsonMappings = (mode) => ["fldTags", "fldRange", "fldStretch", "fldPrice", "fldEmpty"].map((id) => mapping(id, AIRTABLE_DATA, mode));
const withJson = (value) => {
  const p = product();
  if (value !== undefined) p.metafields["custom.airtable_data"] = { type: "json", value: JSON.stringify(value) };
  return p;
};

test("Airtable values keep their shape in JSON", () => {
  assert.equal(jsonValue("  High stretch "), "High stretch");
  assert.equal(jsonValue(99.95), 99.95);
  assert.equal(jsonValue(false), false);
  assert.equal(jsonValue(0), 0);
  assert.deepEqual(jsonValue(["Wrap", "Cami"]), ["Wrap", "Cami"]);
  // Lookups hold one value in a list; selects and linked records are objects with a name.
  assert.equal(jsonValue(["Tencel Basic"]), "Tencel Basic");
  assert.equal(jsonValue({ name: "High" }), "High");
  assert.deepEqual(jsonValue([{ linkId: "rec1", name: "NAVY" }, { linkId: "rec2", name: "PINK" }]), ["NAVY", "PINK"]);
  assert.equal(jsonValue([{ id: "att1", url: "https://example.com/x.pdf", filename: "PO3788.pdf" }]), "PO3788.pdf");
  for (const empty of [null, undefined, "", "  ", [], [null, ""], { error: "#ERROR!" }]) assert.equal(jsonValue(empty), undefined);
});

test("fields mapped to one JSON metafield are combined into a single object", () => {
  const { rows, changes } = buildPreview(record, product(), jsonMappings("replace"), jsonDefinitions);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].action, "set");
  assert.deepEqual(rows[0].combined, { included: 4, of: 5 });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].metafieldType, "json");
  // Keyed by Airtable field name, in mapping order, with the empty field left out.
  assert.equal(
    changes[0].value,
    JSON.stringify({ "Sub-Category": ["Wrap", "Cami"], "Range Tag": "tops", "Stretch Rating": "High stretch", "Confirmed RRP": 99.95 })
  );
  const [request] = buildRequests(product().id, changes);
  assert.equal(request.name, "metafieldsSet");
  assert.deepEqual(JSON.parse(request.variables.metafields[0].value)["Sub-Category"], ["Wrap", "Cami"]);
});

test("a JSON metafield is left alone when Shopify already holds the same object", () => {
  const same = { "Confirmed RRP": 99.95, "Stretch Rating": "High stretch", "Range Tag": "tops", "Sub-Category": ["Wrap", "Cami"] };
  const { rows, changes } = buildPreview(record, withJson(same), jsonMappings("replace"), jsonDefinitions);
  assert.equal(rows[0].action, "unchanged");
  assert.equal(changes.length, 0);
});

test("JSON modes: replace drops other keys, merge keeps them, new only fills an empty metafield", () => {
  const existing = { "Range Tag": "old", Note: "kept by hand" };
  const value = (mode, current) => {
    const { rows, changes } = buildPreview(record, withJson(current), jsonMappings(mode), jsonDefinitions);
    return { row: rows[0], value: changes[0] && JSON.parse(changes[0].value) };
  };
  assert.equal(value("replace", existing).value.Note, undefined);
  assert.deepEqual(value("merge", existing).value, {
    "Range Tag": "tops",
    Note: "kept by hand",
    "Sub-Category": ["Wrap", "Cami"],
    "Stretch Rating": "High stretch",
    "Confirmed RRP": 99.95,
  });
  assert.equal(value("new", existing).row.action, "skip");
  assert.equal(value("new", undefined).row.action, "set");
  // There's nothing to merge keys into when Shopify holds a list.
  const list = value("merge", ["a"]);
  assert.equal(list.row.action, "skip");
  assert.match(list.row.reason, /isn't an object/);
});

test("a JSON metafield whose Airtable fields are all empty is skipped", () => {
  const { rows, changes } = buildPreview(record, product(), [mapping("fldEmpty", AIRTABLE_DATA, "replace")], jsonDefinitions);
  assert.equal(rows[0].action, "skip");
  assert.equal(rows[0].reason, "The Airtable fields are empty");
  assert.equal(changes.length, 0);
});

// ---------- Mapping rules ----------
const table = {
  fields: [
    { id: "fldTags", name: "Sub-Category" },
    { id: "fldRange", name: "Range Tag" },
    { id: "fldPdf", name: "PDF BULK TECH PACK " },
  ],
};

test("several rows may share a JSON metafield, but only in one mode", () => {
  const rows = (a, b) => [mapping("fldTags", AIRTABLE_DATA, a), mapping("fldRange", AIRTABLE_DATA, b)];
  assert.equal(validateMappings(rows("replace", "replace"), table, jsonDefinitions).mappings.length, 2);
  assert.equal(validateMappings(rows("new", "new"), table, jsonDefinitions).mappings.length, 2);
  assert.match(validateMappings(rows("replace", "merge"), table, jsonDefinitions).error, /same “Existing data” setting/);
  // Other fields still only take several rows when they all merge.
  const stretch = "product:metafield:custom.stretch";
  assert.match(validateMappings([mapping("fldTags", stretch, "replace"), mapping("fldRange", stretch, "replace")], table, jsonDefinitions).error, /Set them all to Merge/);
});

// ---------- Tech pack ----------
test("a prefix is kept on tag mappings and refused anywhere else", () => {
  const tags = (prefix) => validateMappings([{ ...mapping("fldTags", "product:tags", "merge"), prefix }], table, jsonDefinitions);
  assert.equal(tags("  ReviewGroup: ").mappings[0].prefix, "ReviewGroup: ");
  assert.equal("prefix" in tags("").mappings[0], false);
  assert.equal("prefix" in tags("   ").mappings[0], false);
  assert.match(tags("a,b").error, /without commas/);
  assert.match(tags("x".repeat(101)).error, /up to 100 characters/);
  assert.match(validateMappings([{ ...mapping("fldTags", "product:title", "replace"), prefix: "x" }], table, jsonDefinitions).error, /Title can't have a prefix/);
});

test("definitions are fetched again when a mapped metafield isn't in the cached copy", async () => {
  const added = { namespace: "custom", key: "review_group", name: "Review group", type: "single_line_text_field", choices: null };
  const loader = (age) => {
    const calls = [];
    const load = async (force = false) => {
      calls.push(force);
      return force
        ? { product: [...definitions.product, added], variant: [], fetchedAt: new Date().toISOString() }
        : { ...definitions, fetchedAt: new Date(Date.now() - age).toISOString() };
    };
    return { calls, load };
  };
  const known = [mapping("fldStretch", "product:metafield:custom.stretch", "replace"), mapping("fldTags", "product:tags", "merge")];
  const fresh = [...known, mapping("fldRange", "product:metafield:custom.review_group", "replace")];

  const stale = loader(60_000);
  assert.equal((await definitionsFor(fresh, stale.load)).product.length, 3);
  assert.deepEqual(stale.calls, [false, true]);

  // Nothing is missing, or the copy was only just fetched: it's used as it is.
  const complete = loader(60_000);
  await definitionsFor(known, complete.load);
  assert.deepEqual(complete.calls, [false]);
  const justFetched = loader(1_000);
  await definitionsFor(fresh, justFetched.load);
  assert.deepEqual(justFetched.calls, [false]);
});

test("the tech pack is a mapping source when its PDF field exists", () => {
  const sources = extractSources(table);
  assert.deepEqual(sources[0], { id: "extract:tech-pack", extract: "tech-pack", label: "Tech pack", name: "Tech pack text", fieldId: "fldPdf", fieldName: "PDF BULK TECH PACK" });
  // Each section of the text is a source too, so a metafield can hold just that part.
  assert.deepEqual(sources.slice(1).map((s) => [s.id, s.name]), [
    ["extract:tech-pack#design", "Tech pack: Design"],
    ["extract:tech-pack#construction", "Tech pack: Construction"],
    ["extract:tech-pack#bom", "Tech pack: BOM"],
    ["extract:tech-pack#care", "Tech pack: Care label"],
    ["extract:tech-pack#measurements", "Tech pack: Measurements"],
    ["extract:tech-pack#garment", "Tech pack: Garment measurements"],
  ]);
  assert.deepEqual(extractSources({ fields: table.fields.slice(0, 2) }), []);
  const ok = validateMappings([mapping("extract:tech-pack", "product:metafield:custom.tech_pack", "replace")], table, jsonDefinitions);
  assert.equal(ok.mappings[0].sourceFieldId, "extract:tech-pack");
  assert.match(validateMappings([mapping("extract:nope", "product:title", "replace")], table, jsonDefinitions).error, /choose an Airtable field/);
});

test("the PDF that gets read is the first one in the field", () => {
  const image = { id: "att1", type: "image/png", filename: "sketch.png" };
  const pdf = { id: "att2", type: "application/pdf", filename: "PO3788.pdf" };
  assert.equal(firstPdf([image, pdf, { id: "att3", type: "application/pdf" }]), pdf);
  assert.equal(firstPdf([image]), null);
  assert.equal(firstPdf(null), null);
});

test("tech pack text is written as it was read, and says why when there isn't any", () => {
  const markdown = "## Measurements\n\n| Field | Value |\n| --- | --- |\n| Style number | 10546 |\n\n## Construction\n- Twin needle hem";
  const mappings = [mapping("extract:tech-pack", "product:metafield:custom.tech_pack", "replace")];
  const read = { fields: [...record.fields, { id: "extract:tech-pack", name: "Tech pack", value: markdown }] };
  const { changes } = buildPreview(read, product(), mappings, jsonDefinitions);
  assert.equal(changes[0].metafieldType, "multi_line_text_field");
  assert.equal(changes[0].value, markdown);

  const unread = { fields: [...record.fields, { id: "extract:tech-pack", name: "Tech pack", value: null, emptyReason: "The tech pack PDF hasn't been read yet" }] };
  const { rows, changes: none } = buildPreview(unread, product(), mappings, jsonDefinitions);
  assert.equal(rows[0].action, "skip");
  assert.equal(rows[0].reason, "The tech pack PDF hasn't been read yet");
  assert.equal(none.length, 0);
});

test("editing the prompt makes earlier results out of date", () => {
  const prompt = EXTRACTS["tech-pack"].prompt;
  assert.equal(promptHash(prompt), promptHash(prompt));
  assert.notEqual(promptHash(prompt), promptHash(`${prompt}\nAlso list the care instructions.`));
});


// ---------- Tech pack sections ----------
const techPack = [
  "## Design",
  "### Sketches",
  "- Funnel neck (front)",
  "",
  "## Construction",
  "### Waist",
  "- Elasticated back waist",
  "",
  "## Bill of materials",
  "_Not found in this PDF._",
  "",
  "## Measurements",
  "| REF | POINT OF MEASURE | 8 | 10 | 12 | GRADE (cm) |",
  "| --- | --- | --- | --- | --- | --- |",
  "| | APPROXIMATE FINISHED GARMENT MEASUREMENTS | | | | |",
  "| A | BUST CIRCUMFERENCE AT UNDERARM | 108 | 113.0 | 118.0 | 5.0 |",
  "| B | HPS NECK TO FRONT HEM | 66.6 | 67.2 | 67.8 | 0.6 |",
  "| C | COLLAR HEIGHT | 5.5 | 5.5 | 5.5 | 0.0 |",
  "",
  "These specifications must be adhered to by the Supplier.",
].join("\n");
const section = (id) => extractSources(table).find((s) => s.section === id);

test("a section source sends only its part of the tech pack text", () => {
  assert.equal(sectionText(techPack, "Construction"), "### Waist\n- Elasticated back waist");
  assert.equal(sectionText(techPack, "construction"), "### Waist\n- Elasticated back waist");
  assert.equal(sectionText(techPack, "Care label"), null);
  assert.deepEqual(sourceText(section("design"), techPack), { value: "### Sketches\n- Funnel neck (front)" });
  assert.deepEqual(sourceText(extractSources(table)[0], techPack), { value: techPack });
});

test("a section that's missing or empty says so instead of sending text", () => {
  assert.match(sourceText(section("bom"), techPack).reason, /tech pack has no bom/);
  // Text read with an older prompt has no such heading at all.
  assert.match(sourceText(section("care"), techPack).reason, /no “Care label” section/);
  assert.equal(sourceText(section("care"), techPack).value, null);
});

test("measurements are sent as the base size and its grade, not as a table", () => {
  assert.equal(
    sourceText(section("measurements"), techPack).value,
    [
      "BUST CIRCUMFERENCE AT UNDERARM: 108cm for Size 8, +5cm per size",
      "HPS NECK TO FRONT HEM: 66.6cm for Size 8, +0.6cm per size",
      "COLLAR HEIGHT: 5.5cm for Size 8, same in all sizes",
    ].join("\n")
  );
});

const spec = (head, ...rows) => [`| POINT OF MEASURE | ${head.join(" | ")} |`, `| --- |${head.map(() => " --- |").join("")}`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");

test("the base size is 8, or S where sizes are lettered", () => {
  assert.equal(measurementLines(spec(["XS", "S", "M", "L"], ["BUST", 102, 108, 114, 120])), "BUST: 108cm for Size S, +6cm per size");
  assert.equal(measurementLines(spec(["SIZE 8", "SIZE 10"], ["WAIST", "74.0", "79.0"])), "WAIST: 74cm for Size 8, +5cm per size");
  assert.equal(measurementLines(spec(["10", "12", "14"], ["WAIST", 79, 84, 89])), "WAIST: 79cm for Size 10, +5cm per size");
});

test("combined and one-size measurements are given as they are", () => {
  assert.equal(measurementLines(spec(["S/M", "M/L"], ["TOTAL BELT LENGTH", 102, 118])), "TOTAL BELT LENGTH: 102cm for S/M, 118cm for M/L");
  assert.equal(measurementLines(spec(["ONE SIZE"], ["CHAIN LENGTH", "48.0"])), "CHAIN LENGTH: 48cm");
});

test("a grade is only stated when every size follows it", () => {
  // An uneven run, and a printed grade the sizes don't follow, are both spelt out size by size.
  assert.equal(measurementLines(spec(["8", "10", "12"], ["HIP", 100, 105, 112])), "HIP: 8 = 100cm, 10 = 105cm, 12 = 112cm (the grade varies between sizes)");
  assert.equal(
    measurementLines(spec(["8", "10", "12", "GRADE"], ["HIP", 100, 105, 110, 4])),
    "HIP: 8 = 100cm, 10 = 105cm, 12 = 110cm (the grade column says 4cm, the sizes don't follow it)"
  );
  // With only the base size filled in, the printed grade is all there is to go on.
  assert.equal(measurementLines(spec(["8", "10", "12", "GRADE"], ["HIP", 100, "", "", 5])), "HIP: 100cm for Size 8, +5cm per size");
  assert.equal(measurementLines(spec(["8", "10", "12"], ["RISE", 30, 29.5, 29])), "RISE: 30cm for Size 8, -0.5cm per size");
});

test("text without a sized table isn't treated as measurements", () => {
  assert.equal(measurementLines("| Field | Value |\n| --- | --- |\n| Style number | 60387 |"), null);
  assert.equal(measurementLines("No spec sheet in this pack."), null);
  // The section's text is then sent as it was read.
  assert.equal(sourceText(section("measurements"), "## Measurements\nSee supplier sheet.").value, "See supplier sheet.");
});

// ---------- Garment measurements ----------
test("garment measurements are the spec table as numbers for every size, in the fit card's order", () => {
  assert.deepEqual(sourceText(section("garment"), techPack).value, {
    unit: "cm",
    base_size: "8",
    source: "techpack",
    sizes: ["8", "10", "12"],
    rows: [
      { key: "bust", label: "Bust", values: [108, 113, 118] },
      { key: "front_length", label: "Front length", values: [66.6, 67.2, 67.8] },
    ],
  });
});

test("garment measurements fill blank sizes from the grade and leave out lining and one-side rows", () => {
  const value = garmentMeasurements(
    spec(
      ["SIZE 6", "SIZE 8", "SIZE 10", "GRADE"],
      ["BUST CIRCUMFERENCE AT UNDERARM", 88, 93, 98, ""],
      ["HPS NECK TO FRONT HEM", "", 66, "", 0.6],
      ["BACK SHOULDER WIDTH", 33.2, 33.8, 34.4, ""],
      ["BUST CIRCUMFERENCE - LINING", 86, 91, 96, ""],
      ["LEFT SLEEVE LENGTH", 20, 21, 22, ""]
    )
  );
  assert.deepEqual(value.sizes, ["6", "8", "10"]);
  assert.deepEqual(value.rows, [
    { key: "bust", label: "Bust", values: [88, 93, 98] },
    { key: "shoulder", label: "Shoulder", values: [33.2, 33.8, 34.4] },
    { key: "front_length", label: "Front length", values: [65.4, 66, 66.6] },
  ]);
});

test("pants lead with waist, hip and inside leg, and the better-named waist wins", () => {
  const value = garmentMeasurements(
    spec(
      ["8", "10"],
      ["WAIST CIRCUMFERENCE", 72, 77],
      ["WAIST CIRCUMFERENCE - RELAXED", 74, 79],
      ["HIP CIRCUMFERENCE", 100, 105],
      ["CENTRE FRONT LENGTH", 60, 61],
      ["INLEG LENGTH", 78, 78]
    )
  );
  assert.deepEqual(value.rows.map((r) => [r.key, r.values[0]]), [["waist", 74], ["hip", 100], ["inleg", 78], ["length", 60]]);
});

test("a spec table without 2 known measurements isn't sent as garment measurements, nor is the text", () => {
  assert.equal(garmentMeasurements(spec(["8", "10"], ["COLLAR HEIGHT", 5.5, 5.5])), null);
  assert.equal(garmentMeasurements("No spec sheet in this pack."), null);
  const sent = sourceText(section("garment"), "## Measurements\nSee supplier sheet.");
  assert.equal(sent.value, null);
  assert.match(sent.reason, /no size table/);
});

test("garment measurements are written as the table itself, not keyed by field name", () => {
  const mappings = builtinMappings(boxTable).filter((m) => m.target.endsWith("garment_measurements"));
  assert.equal(mappings[0].sourceFieldId, "extract:tech-pack#garment");
  const value = sourceText(section("garment"), techPack).value;
  const box = { fields: [{ id: "extract:tech-pack#garment", name: "Tech pack: Garment measurements", value }] };
  const { rows, changes } = buildPreview(box, product(), mappings, builtinDefinitions);
  assert.equal(rows[0].action, "set");
  assert.deepEqual(JSON.parse(changes[0].value), value);
  // Nothing to write: the reason why, not an empty object.
  const empty = { fields: [{ id: "extract:tech-pack#garment", name: "Tech pack: Garment measurements", value: null, emptyReason: "The tech pack PDF hasn't been read yet" }] };
  const skipped = buildPreview(empty, product(), mappings, builtinDefinitions);
  assert.equal(skipped.rows[0].action, "skip");
  assert.equal(skipped.rows[0].reason, "The tech pack PDF hasn't been read yet");
  assert.equal(skipped.changes.length, 0);
});

// ---------- Built-in mappings ----------
const boxTable = {
  fields: [
    ...["REX Description", "Description", "REX Col Name", "COLOURWAY", "Category", "Sub-Category", "Super-Category", "PO#"].map((name, i) => ({ id: `fldId${i}`, name })),
    // Airtable has this one with a trailing space.
    ...["Fiber Comp % ", "Fabric Weight", "Handfeel & Finish", "Stretch Rating", "Fabric Tag"].map((name, i) => ({ id: `fldFab${i}`, name })),
    ...["Size Set", "ACTIVE SIZES", "Sizing Advice", "Fit Type"].map((name, i) => ({ id: `fldSize${i}`, name })),
    { id: "fldPdf", name: "PDF BULK TECH PACK" },
  ],
};
const builtinDefinitions = {
  product: BUILTINS.map((b) => ({ namespace: b.namespace ?? "mmm", key: b.key, name: b.name, type: b.type, choices: null })),
  variant: [],
};

test("built-in mappings cover every source metafield without anything being saved", () => {
  const mappings = builtinMappings(boxTable);
  assert.deepEqual([...new Set(mappings.map((m) => m.target))], BUILTINS.map(builtinTarget));
  assert.ok(mappings.every((m) => m.mode === "replace" && m.builtin));
  const sources = (key) => mappings.filter((m) => m.target === `product:metafield:mmm.${key}`).map((m) => m.sourceFieldId);
  // Fields with a fallback become one "first of" source; a field the table doesn't have is marked missing.
  assert.deepEqual(sources("source_identity"), ["first:fldId0,fldId1", "first:fldId2,fldId3", "fldId4", "fldId5", "fldId6", "fldId7"]);
  assert.deepEqual(sources("source_fabric"), ["fldFab0", "fldFab1", "fldFab2", "fldFab3", "fldFab4"]);
  assert.deepEqual(sources("source_sizing"), ["fldSize0", "fldSize1", "fldSize2", "fldSize3", "missing:Sizing / Description Notes"]);
  assert.deepEqual(sources("techpack_care_label"), ["extract:tech-pack#care"]);
});

test("a fallback field is used only when the first one is empty, and keeps the first one's name", () => {
  const fields = (rex, colourway) => [
    { id: "fldId2", name: "REX Col Name", value: rex },
    { id: "fldId3", name: "COLOURWAY", value: colourway },
  ];
  const first = (rex, colourway) => {
    const r = { fields: fields(rex, colourway) };
    addFirstOfFields(r, ["first:fldId2,fldId3", "fldId4"]);
    return r.fields.at(-1);
  };
  assert.deepEqual(first("BLACK PRINT", ["BLK/WHT"]), { id: "first:fldId2,fldId3", name: "REX Col Name", value: "BLACK PRINT" });
  assert.deepEqual(first(" ", ["BLK/WHT"]), { id: "first:fldId2,fldId3", name: "REX Col Name", value: ["BLK/WHT"] });
  assert.deepEqual(first(null, []), { id: "first:fldId2,fldId3", name: "REX Col Name", value: null });
});

test("built-in fields are saved as one JSON object per source metafield", () => {
  const mappings = builtinMappings(boxTable).filter((m) => m.target.endsWith("source_fabric"));
  const box = {
    fields: [
      { id: "fldFab0", name: "Fiber Comp %", value: "85% Lyocell 15% Nylon" },
      { id: "fldFab1", name: "Fabric Weight", value: { name: "Light" } },
      { id: "fldFab2", name: "Handfeel & Finish", value: "Silky, Smooth" },
      { id: "fldFab3", name: "Stretch Rating", value: { name: "0 – No Stretch" } },
      { id: "fldFab4", name: "Fabric Tag", value: null },
    ],
  };
  const { rows, changes } = buildPreview(box, product(), mappings, builtinDefinitions);
  assert.equal(rows[0].label, "Source: Fabric");
  assert.deepEqual(JSON.parse(changes[0].value), {
    "Fiber Comp %": "85% Lyocell 15% Nylon",
    "Fabric Weight": "Light",
    "Handfeel & Finish": "Silky, Smooth",
    "Stretch Rating": "0 – No Stretch",
  });
});

test("a built-in mapping says which definition it's waiting for", () => {
  const mappings = builtinMappings(boxTable).filter((m) => m.target.endsWith("techpack_care_label"));
  const box = { fields: [{ id: "extract:tech-pack#care", name: "Tech pack: Care label", value: "Cold hand wash" }] };
  const none = buildPreview(box, product(), mappings, { product: [], variant: [] });
  assert.equal(none.rows[0].label, "Tech pack: Care label");
  assert.equal(none.rows[0].reason, "Create the metafield definition mmm.techpack_care_label (multi_line_text_field) in Shopify");
  assert.equal(none.changes.length, 0);

  const wrong = { product: [{ namespace: "mmm", key: "techpack_care_label", name: "Care", type: "single_line_text_field", choices: null }], variant: [] };
  assert.match(buildPreview(box, product(), mappings, wrong).rows[0].reason, /is a single_line_text_field metafield in Shopify, and has to be multi_line_text_field/);
  assert.equal(buildPreview(box, product(), mappings, builtinDefinitions).changes[0].value, "Cold hand wash");
});

test("a mapping saved in Mapping replaces the built-in one for the same Shopify field", () => {
  const saved = [mapping("fldFab0", "product:metafield:mmm.source_fabric", "merge"), mapping("fldId4", "product:tags", "merge")];
  const all = withBuiltins(saved, boxTable);
  assert.deepEqual(all.filter((m) => m.target.endsWith("source_fabric")), [saved[0]]);
  assert.ok(all.includes(saved[1]));
  assert.equal(all.filter((m) => m.builtin).length, builtinMappings(boxTable).length - 5);

  const listed = describeBuiltins(saved, { product: builtinDefinitions.product.slice(1), variant: [] });
  assert.deepEqual(listed.slice(0, 3).map((b) => [b.metafield, b.status]), [["mmm.source_identity", "missing"], ["mmm.source_fabric", "overridden"], ["mmm.source_sizing", "ready"]]);
  assert.equal(listed[0].sources[0], "REX Description, or Description");
  assert.equal(describeBuiltins([], null)[0].status, "unknown");
});

// ---------- Related product groups ----------
const GROUP_ID = "gid://shopify/Metaobject/60487";
const groupMappings_ = () => builtinMappings(boxTable).filter((m) => m.target === "product:metafield:custom.related_product_group");
const inGroup = (ref) => {
  const p = product();
  p.metafields["custom.related_product_group"] = { type: "metaobject_reference", value: ref?.id ?? null, reference: ref };
  return p;
};
const groupPreview = (group, p = product()) => buildPreview({ fields: [], group }, p, groupMappings_(), builtinDefinitions);

test("the related product group is a metaobject reference fed by the REX Description", () => {
  const [m] = groupMappings_();
  assert.equal(m.sourceFieldId, "fldId0");
  assert.deepEqual(m.builtin, { name: "Related product group", type: "metaobject_reference", group: true });
  const listed = describeBuiltins([], builtinDefinitions).find((b) => b.name === "Related product group");
  assert.deepEqual([listed.metafield, listed.status], ["custom.related_product_group", "ready"]);
});

test("a new colourway joins the group its style's other colourways are in", () => {
  const existing = { id: GROUP_ID, handle: "60487-a", name: "60487A" };
  const { rows, changes } = groupPreview({ key: "glow madrid blogger shirt", from: "Master Product Title", group: existing });
  assert.equal(rows[0].action, "set");
  assert.deepEqual(rows[0].sources, ["Master Product Title"]);
  assert.deepEqual(changes[0].group, { key: "glow madrid blogger shirt", ...existing });
  assert.equal(changes[0].after, "60487A");
});

test("a style with no group yet gets a new one", () => {
  const { changes } = groupPreview({ key: "glimmer madonna top", from: "REX Description", group: null, name: "Glimmer Madonna Top", handle: "glimmer-madonna-top" });
  assert.deepEqual(changes[0].group, { key: "glimmer madonna top", id: null, handle: "glimmer-madonna-top", name: "Glimmer Madonna Top" });
  assert.equal(changes[0].after, "Glimmer Madonna Top (a new group)");
});

test("a product already in a group stays in it", () => {
  const ref = { id: GROUP_ID, handle: "60487-a", displayName: "60487A" };
  const same = groupPreview({ key: "k", from: "Master Product Title", group: { id: GROUP_ID } }, inGroup(ref));
  assert.equal(same.rows[0].action, "unchanged");
  const other = groupPreview({ key: "k", from: "Master Product Title" }, inGroup(ref));
  assert.equal(other.rows[0].action, "skip");
  assert.equal(other.rows[0].reason, "Already in the group “60487A”, which Mouse leaves alone");
  assert.equal(other.changes.length, 0);
});

test("the group row says why it can't be written", () => {
  assert.match(groupPreview(null).rows[0].reason, /no Master Product Title/);
  assert.equal(groupPreview({ key: "k", error: "Run the audit first" }).rows[0].reason, "Run the audit first");
});

test("group keys, names and handles", () => {
  assert.equal(groupKey("  Glow Madrid  BLOGGER shirt "), "glow madrid blogger shirt");
  assert.equal(groupName("GLOW LACE BLOGGER SHIRT"), "Glow Lace Blogger Shirt");
  assert.equal(groupName("glow FRINGE HARLOW DRESS"), "glow FRINGE HARLOW DRESS");
  assert.equal(groupHandle("Tencel/Linen Blogger Shirt"), "tencellinen-blogger-shirt");
  assert.equal(groupHandle("Glow Madrid Blogger Shirt"), "glow-madrid-blogger-shirt");
});

test("the index sends a style to the group most of its colourways are in, and reports the rest", () => {
  const g = (id, name) => ({ id, handle: name.toLowerCase(), name });
  const index = buildIndex([
    { master: "Glow Madrid Blogger Shirt", rex: null, group: g("1", "60487A") },
    { master: null, rex: "GLOW MADRID BLOGGER SHIRT", group: g("1", "60487A") },
    { master: "glow madrid blogger shirt", rex: null, group: g("2", "Glow Madrid") },
    { master: "Layer Up Cami", rex: "Layer Up Cami", group: g("3", "Layer Up Cami") },
    { master: "No group", rex: null, group: null },
  ]);
  assert.deepEqual(Object.keys(index.groups), ["glow madrid blogger shirt", "layer up cami"]);
  assert.equal(index.groups["glow madrid blogger shirt"].name, "60487A");
  assert.deepEqual(index.conflicts, [{ key: "glow madrid blogger shirt", groups: ["60487A (2)", "Glow Madrid (1)"] }]);
  assert.deepEqual(
    indexEntry({ master: null, identity: { value: '{"REX Description":"Layer Up Cami"}' }, relatedGroup: { reference: { id: "3", handle: "layer-up-cami", displayName: "Layer Up Cami" } } }),
    { master: null, rex: "Layer Up Cami", group: { id: "3", handle: "layer-up-cami", name: "Layer Up Cami" } }
  );
});

// ---------- Badges (a list of metaobject references) ----------
const badgeDefinitions = {
  product: [
    {
      namespace: "custom",
      key: "product_badges",
      name: "Product Badges",
      type: "list.metaobject_reference",
      choices: ["sale", "any-2-for-230"],
      choiceLabels: { sale: "SALE", "any-2-for-230": "2 FOR $230" },
      references: { sale: "gid://shopify/Metaobject/1", "any-2-for-230": "gid://shopify/Metaobject/2" },
    },
  ],
  variant: [],
};
const badgeRules = [{ id: "b", sourceFieldId: "fldId5", target: null, mode: "rules", rules: [{ is: "Blogger", target: "product:metafield:custom.product_badges", value: "any-2-for-230" }] }];

test("a badge rule adds the badge to the ones a product has, by id", () => {
  const p = product();
  // SALE, and a badge Mouse can't name (made since it last looked), both stay.
  p.metafields["custom.product_badges"] = { type: "list.metaobject_reference", value: '["gid://shopify/Metaobject/1","gid://shopify/Metaobject/99"]' };
  const { rows, changes } = ruleRows(ruleBox(["Blogger"], [], badgeRules), p, badgeRules, badgeDefinitions);
  assert.deepEqual(rows[0].current, ["sale, gid://shopify/Metaobject/99"]);
  assert.equal(changes[0].value, JSON.stringify(["gid://shopify/Metaobject/1", "gid://shopify/Metaobject/99", "gid://shopify/Metaobject/2"]));
  // Already there: nothing to do.
  p.metafields["custom.product_badges"].value = '["gid://shopify/Metaobject/2"]';
  assert.equal(ruleRows(ruleBox(["Blogger"], [], badgeRules), p, badgeRules, badgeDefinitions).changes.length, 0);
});

test("a badge rule has to name one of the field's entries, and plain mappings can only add badges", () => {
  const table = { fields: [{ id: "fldId5", name: "Sub-Category" }] };
  const row = (value) => [{ id: "b", sourceFieldId: "fldId5", mode: "rules", rules: [{ is: "Blogger", target: "product:metafield:custom.product_badges", value }] }];
  assert.equal(validateMappings(row("ANY-2-FOR-230"), table, badgeDefinitions).mappings[0].rules[0].value, "any-2-for-230");
  assert.match(validateMappings(row("2-for-999"), table, badgeDefinitions).error, /isn't one of Product Badges's entries/);
  const plain = [{ id: "p", sourceFieldId: "fldId5", target: "product:metafield:custom.product_badges", mode: "replace" }];
  assert.match(validateMappings(plain, table, badgeDefinitions).error, /choose merge/);
});

// ---------- Colour [filter] (a list of Shopify's standard colour entries) ----------
const colourDefinitions = (entries) => ({
  product: [
    {
      namespace: "custom",
      key: "colour",
      name: "Colour [filter]",
      type: "list.metaobject_reference",
      choices: entries ? Object.keys(entries) : null,
      references: entries,
    },
  ],
  variant: [],
});
const colourRecord = { fields: [{ id: "fldColour", name: "COLOURWAY", value: "GOLD" }] };
const colourMapping = [mapping("fldColour", "product:metafield:custom.colour", "merge")];

test("a colourway is written to the colour filter as its entry's id", () => {
  const defs = colourDefinitions({ black: "gid://shopify/Metaobject/10", gold: "gid://shopify/Metaobject/12" });
  const { rows, changes } = buildPreview(colourRecord, product(), colourMapping, defs);
  assert.equal(rows[0].action, "set");
  assert.equal(changes[0].value, JSON.stringify(["gid://shopify/Metaobject/12"]));
});

test("a colourway with no matching entry is skipped, and plain text never goes to a metaobject field", () => {
  const unknown = buildPreview({ fields: [{ id: "fldColour", name: "COLOURWAY", value: "CHOC" }] }, product(), colourMapping, colourDefinitions({ gold: "gid://shopify/Metaobject/12" }));
  assert.equal(unknown.rows[0].action, "skip");
  assert.match(unknown.rows[0].reason, /CHOC.*isn't one of/);
  assert.equal(unknown.changes.length, 0);
  // Entries Mouse couldn't read: skipped with a reason, not sent as "GOLD".
  const unread = buildPreview(colourRecord, product(), colourMapping, colourDefinitions(null));
  assert.equal(unread.rows[0].action, "skip");
  assert.match(unread.rows[0].reason, /can't read the entries/);
  assert.equal(unread.changes.length, 0);
  assert.equal(coerce("GOLD", "reference-list", []), null);
});

test("the Shopify connection is checked for the scopes Mouse needs, a write scope covering its read", () => {
  const before = ["write_products", "read_products", "write_product_listings", "write_product_feeds"];
  const stock = ["read_inventory", "read_locations", "read_orders", "read_all_orders"];
  assert.deepEqual(missingScopes(before), ["write_metaobjects", "read_metaobject_definitions", ...stock]);
  assert.deepEqual(missingScopes([...before, "write_metaobjects", "write_metaobject_definitions", ...stock]), []);
  assert.deepEqual(missingScopes([...before, "write_metaobjects", "write_metaobject_definitions", "write_inventory", "write_locations", "write_orders", "read_all_orders"]), []);
});

// ---------- Preset choices ----------
const CHOICES = ["Shirts & Blouses", "Elastic Waist", "Wide Leg"];

test("values match a preset choice whatever their case or punctuation, and come out in Shopify's spelling", () => {
  assert.deepEqual(matchChoices(["elastic waist", "SHIRTS AND BLOUSES", "wide-leg ", "Pockets"], CHOICES), {
    items: ["Elastic Waist", "Shirts & Blouses", "Wide Leg"],
    unknown: ["Pockets"],
  });
  assert.deepEqual(coerce(["Elastic waist", "elastic-waist", "Wide Leg"], "list", CHOICES), ["Elastic Waist", "Wide Leg"]);
  assert.equal(coerce("shirts & blouses", "text", CHOICES), "Shirts & Blouses");
  assert.equal(coerce("Pockets", "list", CHOICES), null);
});

test("a list metafield with choices takes the known values and says why when none are known", () => {
  const defs = { product: [{ namespace: "custom", key: "subcategories", name: "Subcategories", type: "list.single_line_text_field", choices: CHOICES }], variant: [] };
  const m = [mapping("fldSub", "product:metafield:custom.subcategories", "replace")];
  const box = (value) => ({ fields: [{ id: "fldSub", name: "Subcategories", value }] });
  const { changes } = buildPreview(box(["wide leg", "Pockets"]), product(), m, defs);
  assert.equal(changes[0].value, JSON.stringify(["Wide Leg"]));
  const none = buildPreview(box(["Pockets"]), product(), m, defs);
  assert.equal(none.rows[0].action, "skip");
  assert.equal(none.rows[0].reason, "“Pockets” isn't one of this metafield's choices");
});

// ---------- Rules ----------
// Motto's bundle rules, as they're set up in Mapping: Sub-Category (fldId5) and Fabric Tag (fldFab4).
const bundleRules = [
  {
    id: "sub",
    sourceFieldId: "fldId5",
    target: null,
    mode: "rules",
    rules: [
      { is: "Blogger", target: "product:templateSuffix", value: "blogger-shirt" },
      { is: "Blogger", target: "product:tags", value: "bundle-blogger" },
    ],
  },
  {
    id: "fabric",
    sourceFieldId: "fldFab4",
    target: null,
    mode: "rules",
    rules: [
      { is: "Tencel Basic", target: "product:templateSuffix", value: "tencel-template" },
      { is: "Tencel Basic", target: "product:tags", value: "bundle-tencel" },
    ],
  },
];

function ruleBox(subCategory, fabricTag, saved = bundleRules) {
  const box = { fields: [{ id: "fldId5", name: "Sub-Category", value: subCategory }, { id: "fldFab4", name: "Fabric Tag", value: fabricTag }] };
  addRuleFields(box, ruleMappings(saved));
  return box;
}

const ruleRows = (box, p = product(), saved = bundleRules, defs = definitions) =>
  buildPreview(box, p, withBuiltins(saved, boxTable).filter((m) => !m.builtin), defs);

test("rules from every row become one mapping per Shopify field, tags only being added to", () => {
  const mappings = ruleMappings(bundleRules);
  assert.deepEqual(mappings.map((m) => [m.target, m.mode]), [["product:templateSuffix", "replace"], ["product:tags", "merge"]]);
  assert.deepEqual(mappings[0].rules.map((r) => r.fieldId), ["fldId5", "fldFab4"]);
  assert.deepEqual(mappings[0].replaces, ["blogger-shirt", "tencel-template"]);
});

test("Blogger and Tencel Basic products get their bundle template and tag", () => {
  const blogger = ruleRows(ruleBox(["Blogger"], []));
  assert.deepEqual(blogger.changes.map((c) => [c.path, c.value]), [["templateSuffix", "blogger-shirt"], ["tags", ["tops", "lmtbyb", "bundle-blogger"]]]);

  // Fabric Tag choices can have a trailing space in Airtable, and case doesn't matter.
  const tencel = ruleRows(ruleBox([], [" tencel basic "]));
  assert.deepEqual(tencel.changes.map((c) => c.value), ["tencel-template", ["tops", "lmtbyb", "bundle-tencel"]]);

  // Both: the first row's template wins, and both tags are added.
  const both = ruleRows(ruleBox(["Blogger"], ["Tencel Basic"]));
  assert.deepEqual(both.changes.map((c) => c.value), ["blogger-shirt", ["tops", "lmtbyb", "bundle-blogger", "bundle-tencel"]]);
});

test("other products keep their template and tags, and the preview says why", () => {
  const p = product();
  p.values.templateSuffix = "special";
  const { rows, changes } = ruleRows(ruleBox(["Harlow"], []), p);
  assert.equal(changes.length, 0);
  assert.deepEqual(rows.map((r) => r.reason), ["No rule for “Harlow”", "No rule for “Harlow”"]);
  assert.equal(ruleRows(ruleBox([], [])).rows[0].reason, "The Airtable field is empty");
});

test("the template rule replaces the default or another rule's template, and leaves a hand-chosen one alone", () => {
  const templateOf = (current, sub, fabric) => {
    const p = product();
    p.values.templateSuffix = current;
    return ruleRows(ruleBox(sub, fabric), p).rows[0];
  };
  assert.deepEqual(templateOf(null, ["Blogger"], []).next, ["blogger-shirt"]);
  assert.deepEqual(templateOf("tencel-template", ["Blogger"], []).next, ["blogger-shirt"]);
  const preorder = templateOf("pre-order", ["Blogger"], []);
  assert.equal(preorder.action, "skip");
  assert.equal(preorder.reason, "Already set to “pre-order” in Shopify, which Mouse leaves alone");
});

test("the tag rules add to a saved tag mapping", () => {
  const tags = { ...mapping("fldTags", "product:tags", "merge"), prefix: "ReviewGroup: " };
  const box = ruleBox(["Blogger"], []);
  box.fields.push({ id: "fldTags", name: "PO#", value: "10511" });
  const { changes } = ruleRows(box, product(), [tags, ...bundleRules]);
  assert.deepEqual(changes.find((c) => c.path === "tags").value, ["tops", "lmtbyb", "ReviewGroup: 10511", "bundle-blogger"]);
});

const SUBCATEGORIES = ["Pants", "Casual Pants", "Wide Leg", "Midi"];
const subDefinitions = {
  product: [{ namespace: "custom", key: "subcategories", name: "Subcategories", type: "list.single_line_text_field", choices: SUBCATEGORIES }],
  variant: [],
};
const subRules = [
  {
    id: "subcat",
    sourceFieldId: "fldId5",
    target: null,
    mode: "rules",
    rules: [
      { is: "elastic waist", target: "product:metafield:custom.subcategories", value: "Pants" },
      { is: "elastic waist", target: "product:metafield:custom.subcategories", value: "Casual Pants" },
      { is: "wide-leg", target: "product:metafield:custom.subcategories", value: "Wide Leg" },
    ],
  },
];

test("rules to a list metafield write every value met, as the list", () => {
  const { changes } = ruleRows(ruleBox(["Elastic Waist", "wide-leg", "Pockets"], [], subRules), product(), subRules, subDefinitions);
  assert.equal(changes[0].value, JSON.stringify(["Pants", "Casual Pants", "Wide Leg"]));
});

test("rules are checked when saved: a value has to be one of the metafield's choices, and spelled as Shopify has it", () => {
  const table = { fields: [{ id: "fldId5", name: "Sub-Category" }] };
  const row = (rules) => [{ id: "r1", sourceFieldId: "fldId5", mode: "rules", rules }];
  const ok = validateMappings(row([{ is: " Elastic Waist ", target: "product:metafield:custom.subcategories", value: "casual pants" }]), table, subDefinitions);
  assert.deepEqual(ok.mappings, [{ id: "r1", sourceFieldId: "fldId5", target: null, mode: "rules", rules: [{ is: "Elastic Waist", target: "product:metafield:custom.subcategories", value: "Casual Pants" }] }]);
  assert.match(validateMappings(row([{ is: "x", target: "product:metafield:custom.subcategories", value: "Jeans" }]), table, subDefinitions).error, /isn't one of Subcategories's choices/);
  assert.match(validateMappings(row([]), table, subDefinitions).error, /add at least one rule/);
  assert.match(validateMappings(row([{ is: "x", target: "product:status", value: "ACTIVE" }]), table, subDefinitions).error, /can't write to Status/);
  // Two rows of rules can write the same field; a plain mapping replacing it as well can't.
  const both = [...row([{ is: "a", target: "product:templateSuffix", value: "t" }]), { id: "r2", sourceFieldId: "fldId5", mode: "rules", rules: [{ is: "b", target: "product:templateSuffix", value: "u" }] }];
  assert.ok(validateMappings(both, table, subDefinitions).mappings);
  const clash = [...both, { id: "r3", sourceFieldId: "fldId5", target: "product:templateSuffix", mode: "replace" }];
  assert.match(validateMappings(clash, table, subDefinitions).error, /Use rules or a mapping for it, not both/);
});

// ---------- Backfill ----------
test("repeat boxes of a colourway share a key, so only the newest is synced", () => {
  assert.equal(colourwayKey({ SKU: "9449_" }), "sku:9449");
  assert.equal(colourwayKey({ SKU: " 9449 " }), colourwayKey({ SKU: "9449_" }));
  assert.equal(colourwayKey({ SKU: "", "PATTERN#": ["60487a"], COLOURWAY: [{ name: "Teal" }] }), "pc:60487A|TEAL");
  assert.equal(colourwayKey({ "PATTERN#": ["60487A"] }), null);
});

test("the re-sync writes the group plus the fields asked for, rules included, but never from a saved tech pack mapping", () => {
  const sub = mapping("fldSub", "product:metafield:custom.subcategories", "replace");
  const pdf = mapping("extract:tech-pack#design", "product:metafield:custom.design", "replace");
  const all = withBuiltins([sub, pdf, mapping("fldTags", "product:tags", "merge"), ...bundleRules], boxTable);
  assert.deepEqual(all.filter(groupMappings()).map((m) => m.target), [GROUP_TARGET]);
  const picked = all.filter(groupMappings(["product:metafield:custom.subcategories", "product:metafield:custom.design", "product:templateSuffix"]));
  assert.deepEqual(picked.map((m) => m.target), [GROUP_TARGET, "product:metafield:custom.subcategories", "product:templateSuffix"]);
  // Garment measurements can be asked for: they only use tech packs Mouse has already read.
  const garment = "product:metafield:mmm.garment_measurements";
  assert.deepEqual(all.filter(groupMappings([garment])).map((m) => m.target).sort(), [GROUP_TARGET, garment].sort());
  // The other tech pack built-ins can't.
  assert.deepEqual(all.filter(groupMappings(["product:metafield:mmm.techpack_measurements"])).map((m) => m.target), [GROUP_TARGET]);
});

test("the migration table is the rules that write to the new metafield", () => {
  assert.deepEqual(migrationTable([...subRules, ...bundleRules], "product:metafield:custom.subcategories"), {
    "elastic waist": ["Pants", "Casual Pants"],
    "wide-leg": ["Wide Leg"],
  });
});

test("old values holding several subcategories can be split", () => {
  assert.deepEqual(splitItems(["Midi, Wrap; Work", "Pants"], true), ["Midi", "Wrap", "Work", "Pants"]);
  assert.deepEqual(splitItems(["Midi, Wrap"], false), ["Midi, Wrap"]);
});

test("old subcategories become the new ones through the table, and the rest is reported", () => {
  const table = { "elastic waist": ["Pants", "Casual Pants"], "Wide leg": "Wide Leg", "Old thing": [], "Typo": ["Wde Leg"] };
  const choices = ["Pants", "Casual Pants", "Wide Leg", "Midi"];
  assert.deepEqual(migrateValues(["Elastic Waist", "wide-leg", "Pockets", "Old thing", "typo"], ["Midi"], table, choices), {
    items: ["Midi", "Pants", "Casual Pants", "Wide Leg"],
    unmapped: ["Pockets"],
    invalid: ["Wde Leg"],
  });
  // Nothing new to add when the product already has them.
  assert.deepEqual(migrateValues(["elastic waist"], ["pants", "Casual Pants"], table, choices).items, ["pants", "Casual Pants"]);
});

test("metafield values are counted per list item", () => {
  assert.deepEqual(metafieldItems('["Elastic Waist","elastic waist"]'), ["Elastic Waist", "elastic waist"]);
  assert.deepEqual(metafieldItems("Elastic Waist"), ["Elastic Waist"]);
  assert.deepEqual(metafieldItems("[not json"), ["[not json"]);
  assert.deepEqual(metafieldItems(null), []);
});

test("a report counts every outcome and its CSV quotes what needs quoting", () => {
  const report = newReport();
  note(report, "written", { box: "B7267", product: 'Glow "Madrid", Teal', after: ["a", "b"] });
  note(report, "written");
  note(report, "no product", { detail: "No Shopify product has 60487A as its vendor" });
  assert.deepEqual(report.counts, { written: 2, "no product": 1 });
  const csv = reportCsv(report).split("\n");
  assert.equal(csv[0], "outcome,box,recordId,productId,product,field,before,after,detail");
  assert.equal(csv[1], 'written,B7267,,,"Glow ""Madrid"", Teal",,,"a, b",');
});

// ---------- The colour filter (colours.mjs) ----------
const colourFilter = (entries) => ({
  product: [
    {
      namespace: "custom",
      key: "colour",
      name: "Colour [filter]",
      type: "list.metaobject_reference",
      metaobjectType: "shopify--color-pattern",
      choices: entries ? Object.keys(entries) : null,
      choiceLabels: entries ? Object.fromEntries(Object.keys(entries).map((h) => [h, h])) : null,
      references: entries,
    },
  ],
  variant: [],
});
const ENTRIES = Object.fromEntries(FILTER_HANDLES.map((h, i) => [h, `gid://shopify/Metaobject/${i + 1}`]));
const colourBuiltin = () => builtinMappings(boxTable).filter((m) => m.builtin.colours);
// A box as loadRecord (box-sync.mjs) gives it: with the "first of" field the built-in reads.
const colourBox = (rex, colourway = null) => {
  const box = { fields: [{ id: "fldId2", name: "REX Col Name", value: rex }, { id: "fldId3", name: "COLOURWAY", value: colourway }] };
  addFirstOfFields(box, colourBuiltin().map((m) => m.sourceFieldId));
  return box;
};
const coloursOf = (change) => JSON.parse(change.value).map((id) => Object.keys(ENTRIES).find((h) => ENTRIES[h] === id));

test("a Rex colour name on the sheet gets the sheet's filter colours; any other is read word by word", () => {
  assert.deepEqual(filterColours("CHOC/PINK"), { colours: ["brown", "pink"], how: "table" });
  assert.deepEqual(filterColours(" black animal "), { colours: ["animal-print", "black"], how: "table" });
  assert.deepEqual(filterColours("Black-Gold Stitch"), { colours: ["black", "gold"], how: "table" });
  assert.deepEqual(filterColours("PLUM STRIPE"), { colours: ["purple", "stripe"], how: "words" });
  assert.deepEqual(filterColours("blk/wht"), { colours: ["black", "white"], how: "words" });
  assert.deepEqual(filterColours("DUSTY ORCHID"), { colours: ["pink", "purple"], how: "words" });
  assert.deepEqual(filterColours("NAVYSPECKLE"), { colours: ["blue", "print", "navy"], how: "words" });
  assert.deepEqual(filterColours("ZIGGY"), { colours: [], how: null });
  assert.deepEqual(filterColours(""), { colours: [], how: null });
  // Every colour the sheet names is one of the filter colours, and the words know every filter colour's own name.
  for (const colours of Object.values(TABLE)) for (const c of colours) assert.ok(FILTER_HANDLES.includes(c), c);
  for (const f of FILTERS) assert.ok(filterColours(f.label).colours.includes(f.handle), f.label);
});

test("the colour filter is written in full from REX Col Name, or COLOURWAY without one", () => {
  const defs = colourFilter(ENTRIES);
  const { rows, changes } = buildPreview(colourBox("CHOC/PINK"), product(), colourBuiltin(), defs);
  assert.equal(rows[0].label, "Colour [filter]");
  assert.equal(rows[0].action, "set");
  assert.deepEqual(coloursOf(changes[0]), ["brown", "pink"]);
  assert.deepEqual(rows[0].next, ["brown, pink"]);

  // The colourway stands in, and a product's old colours go: the filter holds the colourway's colours and no more.
  const held = product();
  held.metafields["custom.colour"] = { type: "list.metaobject_reference", value: JSON.stringify([ENTRIES.black, ENTRIES.gold]) };
  const fallback = buildPreview(colourBox(null, [{ linkId: "rec1", name: "PLUM STRIPE" }]), held, colourBuiltin(), defs);
  assert.deepEqual(coloursOf(fallback.changes[0]), ["purple", "stripe"]);
  assert.deepEqual(fallback.rows[0].current, ["black, gold"]);
  // The same colours again: nothing to write.
  assert.equal(buildPreview(colourBox("BLACK/GOLD"), held, colourBuiltin(), defs).rows[0].action, "unchanged");
});

test("a colour name Mouse can't read leaves the filter alone and says so", () => {
  const defs = colourFilter(ENTRIES);
  const unknown = buildPreview(colourBox("ZIGGY"), product(), colourBuiltin(), defs);
  assert.equal(unknown.rows[0].action, "skip");
  assert.match(unknown.rows[0].reason, /No filter colour for “ZIGGY”/);
  assert.equal(unknown.changes.length, 0);
  const empty = buildPreview(colourBox(null), product(), colourBuiltin(), defs);
  assert.equal(empty.rows[0].action, "skip");
  assert.equal(empty.changes.length, 0);
  // A filter colour Shopify's Color list doesn't have yet is left out, and nothing goes as plain text.
  const partial = buildPreview(colourBox("CHOC/PINK"), product(), colourBuiltin(), colourFilter({ brown: ENTRIES.brown }));
  assert.deepEqual(JSON.parse(partial.changes[0].value), [ENTRIES.brown]);
});

test("rules on the colourway add to the colour filter, and a mapping of its own replaces the built-in", () => {
  const defs = colourFilter(ENTRIES);
  const rules = [{ id: "r", sourceFieldId: "fldId3", mode: "rules", rules: [{ is: "ZIGGY", target: "product:metafield:custom.colour", value: "purple" }] }];
  const all = withBuiltins(rules, boxTable);
  assert.ok(all.some((m) => m.builtin?.colours));
  assert.equal(describeBuiltins(rules, defs).find((b) => b.metafield === "custom.colour").status, "ready");
  // The sheet's colours, then the rule's.
  const box = colourBox("CHOC", [{ linkId: "rec1", name: "ZIGGY" }]);
  addRuleFields(box, all);
  const { changes } = buildPreview(box, product(), all.filter((m) => m.target === "product:metafield:custom.colour"), defs);
  assert.deepEqual(coloursOf(changes.at(-1)), ["brown", "purple"]);

  const own = [mapping("fldId3", "product:metafield:custom.colour", "merge")];
  assert.ok(!withBuiltins(own, boxTable).some((m) => m.builtin?.colours));
  assert.equal(describeBuiltins(own, defs).find((b) => b.metafield === "custom.colour").status, "overridden");
  // A saved mapping to the filter still translates the colour name, and only adds.
  const held = product();
  held.metafields["custom.colour"] = { type: "list.metaobject_reference", value: JSON.stringify([ENTRIES.gold]) };
  assert.deepEqual(coloursOf(buildPreview(colourBox(null, "CHOC"), held, own, defs).changes[0]), ["gold", "brown"]);
});

test("the Mapping page is told which filter colours Shopify lacks and which entries are extra", () => {
  const { filters, extras, names } = describeColours(colourFilter({ black: "gid://1", beige: "gid://2" }));
  assert.deepEqual(filters.filter((f) => f.inShopify).map((f) => f.handle), ["black"]);
  assert.equal(filters.filter((f) => f.inShopify === false).length, FILTERS.length - 1);
  assert.deepEqual(extras, [{ handle: "beige", label: "beige" }]);
  assert.ok(names > 600);
  assert.equal(describeColours(null).filters[0].inShopify, null);
});
