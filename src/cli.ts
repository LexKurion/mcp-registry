import { readFile } from "node:fs/promises";
import { flagValue, parseFlags, writeJson } from "./core.ts";
import { McpRegistry, type RegistryPolicy, type ServerDefinition } from "./index.ts";

export async function main(args = process.argv.slice(2)): Promise<void> {
  const { positional, flags } = parseFlags(args);
  const command = positional[0];
  if (!command || command === "help" || flags.has("help")) {
    process.stdout.write("Usage: mcp-registry <register|update|approve|version|list|check|audit> [args] [--db path] [--audit path] [--policy policy.json] [--json]\n");
    return;
  }
  const db = flagValue(flags, "db") ?? ".mcp-registry/catalog.sqlite";
  const audit = flagValue(flags, "audit") ?? ".mcp-registry/audit.jsonl";
  const policyPath = flagValue(flags, "policy");
  const policy = policyPath ? JSON.parse(await readFile(policyPath, "utf8")) as RegistryPolicy : {};
  const registry = new McpRegistry(db, audit, policy);
  try {
    let output: unknown;
    if (command === "register") {
      if (!positional[1]) throw new Error("register requires a server definition JSON file");
      registry.register(JSON.parse(await readFile(positional[1], "utf8")) as ServerDefinition);
      output = { registered: true, approved: false };
    } else if (command === "update") {
      if (!positional[1]) throw new Error("update requires a complete server definition JSON file");
      const server = JSON.parse(await readFile(positional[1], "utf8")) as ServerDefinition;
      registry.update(server);
      output = registry.get(server.id);
    } else if (command === "approve") {
      if (!positional[1]) throw new Error("approve requires a server id");
      registry.approve(positional[1]);
      output = registry.get(positional[1]);
    } else if (command === "version") {
      if (!positional[1] || !positional[2]) throw new Error("version requires a server id and new version");
      registry.setVersion(positional[1], positional[2]);
      output = registry.get(positional[1]);
    } else if (command === "list") {
      output = registry.list();
    } else if (command === "check") {
      const id = positional[1];
      if (!id) throw new Error("check requires a server id");
      const permissions = flagValue(flags, "permissions")?.split(",").filter(Boolean) ?? [];
      output = registry.authorize(id, permissions);
      if (!(output as { allowed: boolean }).allowed) process.exitCode = 1;
    } else if (command === "audit") {
      output = registry.audit();
    } else {
      throw new Error(`Unknown command: ${command}`);
    }
    if (flags.has("json") || command === "audit" || command === "list") writeJson(output);
    else process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  } finally {
    registry.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
}
