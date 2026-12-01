import assert from "node:assert/strict";
import { test } from "node:test";

process.env.MCP_TOKEN = "test-token-test-token-test-token-test-token";
const { PROTOCOL_VERSIONS, TOOLS, authorised, handleBody, handleMessage } = await import("../netlify/lib/mcp.mjs");

const req = (headers = {}) => new Request("https://mouse.test/mcp", { headers });

test("the token is accepted as a bearer header or in the URL, and nothing else gets in", () => {
  assert.equal(authorised(req({ authorization: `Bearer ${process.env.MCP_TOKEN}` })), true);
  assert.equal(authorised(req(), { token: process.env.MCP_TOKEN }), true);
  assert.equal(authorised(req({ authorization: "Bearer nope" })), false);
  assert.equal(authorised(req(), { token: "nope" }), false);
  assert.equal(authorised(req()), false);
  const saved = process.env.MCP_TOKEN;
  process.env.MCP_TOKEN = "short";
  assert.equal(authorised(req({ authorization: "Bearer short" })), false, "a short token is treated as unset");
  process.env.MCP_TOKEN = saved;
});

test("initialize negotiates a protocol version and announces tools", async () => {
  const res = await handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } } });
  assert.equal(res.result.protocolVersion, "2025-03-26");
  assert.deepEqual(res.result.capabilities, { tools: { listChanged: false } });
  assert.equal(res.result.serverInfo.name, "motto-mouse");
  const newer = await handleMessage({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "2099-01-01" } });
  assert.ok(PROTOCOL_VERSIONS.includes(newer.result.protocolVersion));
});

test("tools/list returns every tool with a schema and read-only annotations, and no run function", async () => {
  const res = await handleMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" });
  assert.equal(res.result.tools.length, TOOLS.length);
  for (const tool of res.result.tools) {
    assert.match(tool.name, /^[a-z_]+$/);
    assert.ok(tool.description.length > 40, `${tool.name} needs a description`);
    assert.equal(tool.inputSchema.type, "object");
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.run, undefined);
  }
  assert.ok(res.result.tools.some((t) => t.name === "stock_audit"));
});

test("notifications get no response and unknown methods get a JSON-RPC error", async () => {
  assert.equal(await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  const res = await handleMessage({ jsonrpc: "2.0", id: 4, method: "resources/list" });
  assert.equal(res.error.code, -32601);
  const bad = await handleMessage({ jsonrpc: "1.0", id: 5, method: "ping" });
  assert.equal(bad.error.code, -32600);
});

test("a bad tool argument is a tool error, not a protocol error", async () => {
  const res = await handleMessage({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "rex_movements", arguments: { sku: "9166_8; drop" } } });
  assert.equal(res.result.isError, true);
  assert.match(res.result.content[0].text, /letters, numbers/);
  const unknown = await handleBody(JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "rex_delete_everything" } }));
  assert.equal(unknown.body.error.code, -32602);
});

test("rex_query rejects a path that isn't a Rex GET endpoint before touching the network", async () => {
  const res = await handleMessage({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "rex_query", arguments: { path: "/products/1/delete" } } });
  assert.equal(res.result.isError, true);
  assert.match(res.result.content[0].text, /isn't one of the Rex GET endpoints/);
});

test("rex_endpoints answers without Rex and narrows by a word", async () => {
  const res = await handleMessage({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "rex_endpoints", arguments: { search: "voucher" } } });
  const data = JSON.parse(res.result.content[0].text);
  assert.ok(data.endpoints.length >= 2);
  assert.ok(data.endpoints.every((e) => /voucher/i.test(e.path + e.summary)));
});

test("handleBody copes with bad JSON, notifications and batches", async () => {
  assert.equal((await handleBody("{nope")).status, 400);
  assert.deepEqual(await handleBody(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })), { status: 202, body: null });
  const batch = await handleBody(JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }]));
  assert.equal(batch.status, 200);
  assert.deepEqual(batch.body, [{ jsonrpc: "2.0", id: 1, result: {} }]);
});
