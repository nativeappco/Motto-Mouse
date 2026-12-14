import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanComment, cleanFields, InputError } from "../netlify/lib/roadmap.mjs";
import { AREAS, PHASES, STATUSES } from "../netlify/lib/roadmap-config.mjs";

test("cleanFields tidies an update", () => {
  const out = cleanFields({
    title: "  Saved size ",
    notes: "  - one\r\n- two\n ",
    links: [{ label: " PDP ", url: " https://example.com/a " }, { label: "", url: "" }],
    area: "",
    owner: " Liv ",
  });
  assert.deepEqual(out, {
    title: "Saved size",
    notes: "- one\n- two",
    links: [{ label: "PDP", url: "https://example.com/a" }],
    area: null,
    owner: "Liv",
  });
});

test("cleanFields refuses bad values", () => {
  const bad = [
    { title: "  " },
    { status: "blocked" },
    { phase: "march" },
    { area: "Warehouse" },
    { urgent: "yes" },
    { notes: ["a list"] },
    { notes: "x".repeat(20001) },
    { links: [{ label: "x", url: "javascript:alert(1)" }] },
    { links: [{ label: "no url", url: "" }] },
    { sort: 3 },
    { shipped_at: "2026-12-01" },
    { id: "m99" },
  ];
  for (const body of bad) assert.throws(() => cleanFields(body), InputError, JSON.stringify(body));
});

test("cleanFields needs a title and phase to create", () => {
  assert.throws(() => cleanFields({ title: "x" }, { creating: true }), InputError);
  assert.throws(() => cleanFields({ phase: "later" }, { creating: true }), InputError);
  assert.deepEqual(cleanFields({ title: "x", phase: "later" }, { creating: true }), { title: "x", phase: "later" });
});

test("the seed holds 38 valid items", () => {
  const items = JSON.parse(readFileSync(new URL("../roadmap-seed.json", import.meta.url)));
  assert.equal(items.length, 38);
  assert.equal(new Set(items.map((i) => i.id)).size, 38);
  for (const { id, sort, ...fields } of items) {
    assert.match(id, /^m\d+$/);
    assert.ok(Number.isInteger(sort));
    assert.ok(AREAS.includes(fields.area), id);
    assert.ok(PHASES.some((p) => p.key === fields.phase), id);
    assert.ok(STATUSES.some((s) => s.key === fields.status), id);
    cleanFields(fields, { creating: true });
  }
});

test("cleanComment needs some text", () => {
  assert.equal(cleanComment({ body: "  Looks good\r\nShip it  " }), "Looks good\nShip it");
  for (const body of [null, {}, { body: "   " }, { body: 3 }, { body: "x".repeat(10001) }]) {
    assert.throws(() => cleanComment(body), InputError, JSON.stringify(body));
  }
});
