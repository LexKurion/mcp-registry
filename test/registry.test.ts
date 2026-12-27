import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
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

test("rejects credentials in other URL schemes, token shapes and flag values", () => {
  const registry = new McpRegistry(":memory:", join(tmpdir(), `mcp-audit-flags-${Date.now()}.jsonl`));
  // Built at run time so this file holds no key-shaped text.
  const bad = [
    ["postgres://admin:hunter2pw@db/x"],
    ["--db=redis://:hunter2pw@cache:6379"],
    ["github_pat_" + "a1".repeat(16)],
    ["xoxb-" + "1".repeat(20)],
    ["--token", "literalvalue123"],
    ["--password", "literalvalue123"],
    ["--secret", "literalvalue123"],
    ["--api-key", "literalvalue123"],
  ];
  const good = [
    ["postgres://admin:${DB_PASSWORD}@db/x"],
    ["postgres://admin:$DB_PASSWORD@db/x"],
    ["--token", "${TOKEN}"],
    ["--password", "$TOKEN"],
    ["--api-key", "env:API_KEY"],
    ["--secret", "secret://team/key"],
    ["--token", "--verbose"],
    ["--token-file", "/run/token"],
    ["--header", "Authorization: Bearer ${TOKEN}"],
  ];
  try {
    for (const args of bad) assert.throws(() => registry.register({ ...sample, args }), /plaintext credentials/, args.join(" "));
    good.forEach((args, i) => registry.register({ ...sample, id: `good-${i}`, args }));
  } finally {
    registry.close();
  }
});

// Another process holds the write lock for a moment, as a second CLI run would.
async function lockedFor(path: string, ms: number) {
  const code = `const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(${JSON.stringify(path)});
    db.exec("BEGIN EXCLUSIVE");
    process.stdout.write("locked");
    setTimeout(() => db.exec("COMMIT"), ${ms});`;
  const holder = spawn(process.execPath, ["-e", code], { stdio: ["ignore", "pipe", "inherit"] });
  const done = once(holder, "exit");
  await once(holder.stdout, "data");
  return { done };
}

test("waits for another writer instead of failing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mcp-registry-"));
  const path = join(dir, "registry.sqlite");
  const registry = new McpRegistry(path, join(dir, "audit.jsonl"));
  try {
    const lock = await lockedFor(path, 500);
    registry.register(sample);
    assert.equal(registry.get("docs")?.definition.id, "docs");
    await lock.done;
  } finally {
    registry.close();
    await rm(dir, { recursive: true, force: true });
  }
});
