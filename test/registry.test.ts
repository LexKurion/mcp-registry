import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { McpRegistry, type ServerDefinition } from "../src/index.ts";

const sample: ServerDefinition = {
  id: "docs", name: "Documentation", version: "1.2.0", transport: "stdio",
  command: "node", args: ["server.js"], permissions: ["resources:read"],
  credentialRefs: { apiKey: "env:DOCS_API_KEY" }
};

test("requires approval and enforces server and global permissions", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mcp-registry-"));
  const registry = new McpRegistry(":memory:", join(dir, "audit.jsonl"), { allowedPermissions: ["resources:read", "resources:search"] });
  try {
    registry.register(sample);
    assert.equal(registry.authorize("docs", ["resources:read"]).allowed, false);
    registry.approve("docs");
    assert.equal(registry.authorize("docs", ["resources:read"]).allowed, true);
    assert.equal(registry.authorize("docs", ["tools:execute"]).allowed, false);
    registry.setVersion("docs", "1.3.0");
    assert.equal(registry.get("docs")?.approved, false);
    registry.approve("docs");
    registry.update({ ...sample, version: "1.3.0", permissions: ["resources:read", "resources:search"] });
    assert.equal(registry.get("docs")?.approved, false);
    assert.equal(registry.authorize("docs", ["resources:search"]).allowed, false);
    assert.equal(registry.audit().length, 5);
    assert.equal((await readFile(join(dir, "audit.jsonl"), "utf8")).trim().split("\n").length, 5);
  } finally {
    registry.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects plaintext credentials and disallowed permissions", () => {
  const registry = new McpRegistry(":memory:", join(tmpdir(), `mcp-audit-${Date.now()}.jsonl`), { allowedPermissions: ["resources:read"] });
  try {
    assert.throws(() => registry.register({ ...sample, credentialRefs: { key: "super-secret-value" } }), /must be a reference/);
    assert.throws(() => registry.register({ ...sample, permissions: ["tools:execute"] }), /blocked by registry policy/);
    assert.throws(() => registry.register({ ...sample, url: "https://user:password@example.com/mcp", transport: "http" }), /plaintext credentials/);
  } finally {
    registry.close();
  }
});
