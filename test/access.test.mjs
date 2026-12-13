import { test } from "node:test";
import assert from "node:assert/strict";
import { canEditRoadmap, canManageUsers, canSeeActivity, displayName, isAllowedEmail, roleFor } from "../netlify/lib/access.mjs";
import { getSession } from "../netlify/lib/auth.mjs";

test("only motto.com.au and nativeappco.com can sign up", () => {
  for (const ok of ["lizzie@motto.com.au", "Martin@NativeAppCo.com", " liv@motto.com.au "]) assert.equal(isAllowedEmail(ok), true, ok);
  for (const no of ["someone@gmail.com", "x@motto.com.au.evil.com", "x@notmotto.com.au", "motto.com.au", "", null, "a@b@motto.com.au"]) {
    assert.equal(isAllowedEmail(no), false, String(no));
  }
});

test("roles: admin from Identity, Martin always admin, everyone else team", () => {
  assert.equal(roleFor("lizzie@motto.com.au", []), "team");
  assert.equal(roleFor("lizzie@motto.com.au", ["admin"]), "admin");
  assert.equal(roleFor("lizzie@motto.com.au", ["ops"]), "team");
  assert.equal(roleFor("martin@nativeappco.com", []), "admin");
  assert.equal(roleFor("MARTIN@nativeappco.com"), "admin");
});

test("what admins can do that team can't", () => {
  const admin = { role: "admin" };
  const team = { role: "team" };
  for (const can of [canEditRoadmap, canManageUsers, canSeeActivity]) {
    assert.equal(can(admin), true);
    assert.equal(can(team), false);
    assert.equal(can(null), false);
  }
});

test("display name falls back to the email", () => {
  assert.equal(displayName("lizzie@motto.com.au", { full_name: " Lizzie Smith " }), "Lizzie Smith");
  assert.equal(displayName("Lizzie@motto.com.au", {}), "lizzie");
});

test("getSession: no token is signed out, except as the dev user under netlify dev", async () => {
  const saved = { NETLIFY_DEV: process.env.NETLIFY_DEV, CONTEXT: process.env.CONTEXT, DEV_ROLE: process.env.DEV_ROLE };
  try {
    delete process.env.NETLIFY_DEV;
    delete process.env.CONTEXT;
    assert.equal(await getSession(new Request("https://mouse.example/api/session")), null);
    process.env.NETLIFY_DEV = "true";
    assert.equal((await getSession(new Request("https://mouse.example/api/session"))).role, "admin");
    process.env.DEV_ROLE = "team";
    assert.equal((await getSession(new Request("https://mouse.example/api/session"))).role, "team");
  } finally {
    for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
});

test("getSession refuses a write from another site", async () => {
  process.env.NETLIFY_DEV = "true";
  try {
    const from = (origin, method = "POST") => new Request("https://mouse.example/api/roadmap", { method, headers: origin ? { origin } : {} });
    assert.equal(await getSession(from("https://evil.example")), null);
    assert.notEqual(await getSession(from("https://mouse.example")), null);
    assert.notEqual(await getSession(from(null)), null); // server-to-server, e.g. a job starting its background run
    assert.notEqual(await getSession(from("https://evil.example", "GET")), null);
  } finally {
    delete process.env.NETLIFY_DEV;
  }
});

test("Identity events turn away other domains and start new people as team", async () => {
  const { default: events } = await import("../netlify/functions/identity.mjs");
  const event = (email, appMetadata = {}) => {
    const e = { user: { id: "u1", email, userMetadata: { full_name: "Test" }, appMetadata }, denied: false };
    e.deny = () => ((e.denied = true), "denied");
    return e;
  };
  for (const handler of ["userValidate", "userSignup", "userLogin"]) {
    const e = event("someone@gmail.com");
    assert.equal(await events[handler](e), "denied", handler);
  }
  assert.equal(events.userValidate(event("liv@motto.com.au")), undefined);
  const team = await events.userSignup(event("liv@motto.com.au"));
  assert.deepEqual(team.user.appMetadata.roles, ["team"]);
  const martin = await events.userSignup(event("martin@nativeappco.com"));
  assert.deepEqual(martin.user.appMetadata.roles, ["admin"]);
  assert.equal(await events.userLogin(event("liv@motto.com.au")), undefined);
});

test("backfill slices carry on with the job's run key, not just a sign-in", async () => {
  const { hasRunKey } = await import("../netlify/lib/backfill.mjs");
  const job = { key: "a".repeat(64) };
  const req = (k) => new Request("https://mouse.test/api/backfill/run", { method: "POST", headers: k ? { "x-mouse-run-key": k } : {} });
  assert.equal(hasRunKey(req("a".repeat(64)), job), true);
  assert.equal(hasRunKey(req("b".repeat(64)), job), false);
  assert.equal(hasRunKey(req("a"), job), false);
  assert.equal(hasRunKey(req(), job), false);
  assert.equal(hasRunKey(req(""), { }), false, "a job without a key never matches");
});
