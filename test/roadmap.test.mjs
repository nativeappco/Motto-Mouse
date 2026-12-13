import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanFields, InputError } from "../netlify/lib/roadmap.mjs";
import { AREAS, PHASES, STATUSES } from "../netlify/lib/roadmap-config.mjs";
import { canEditRoadmap, checkCredentials } from "../netlify/lib/auth.mjs";

test("cleanFields tidies an update", () => {
  const out = cleanFields({
    title: "  Saved size ",
    notes: ["one", "  ", " two "],
    links: [{ label: " PDP ", url: " https://example.com/a " }, { label: "", url: "" }],
    area: "",
    owner: " Liv ",
  });
  assert.deepEqual(out, {
    title: "Saved size",
    notes: ["one", "two"],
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
    { notes: "a note" },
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

test("named logins and roadmap editors", () => {
  const saved = { ...process.env };
  try {
    Object.assign(process.env, { APP_USERNAME: "motto", APP_PASSWORD: "shared-pw", APP_USERS: "martin:pw-one, Liv@motto.com.au:pw:two\n", ROADMAP_EDITORS: "MARTIN, someone" });
    assert.equal(checkCredentials("motto", "shared-pw"), "motto");
    assert.equal(checkCredentials("martin", "pw-one"), "martin");
    assert.equal(checkCredentials("Liv@motto.com.au", "pw:two"), "Liv@motto.com.au");
    assert.equal(checkCredentials("martin", "shared-pw"), null);
    assert.equal(checkCredentials("martin", ""), null);
    assert.equal(canEditRoadmap({ u: "martin" }), true);
    assert.equal(canEditRoadmap({ u: "motto" }), false);
    assert.equal(canEditRoadmap(null), false);
    delete process.env.ROADMAP_EDITORS;
    assert.equal(canEditRoadmap({ u: "martin" }), false);
  } finally {
    for (const k of ["APP_USERNAME", "APP_PASSWORD", "APP_USERS", "ROADMAP_EDITORS"]) {
      if (k in saved) process.env[k] = saved[k];
      else delete process.env[k];
    }
  }
});
