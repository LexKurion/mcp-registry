import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface ServerDefinition {
  id: string;
  name: string;
  version: string;
  transport: "stdio" | "http";
  command?: string;
  args?: string[];
  url?: string;
  permissions: string[];
  credentialRefs?: Record<string, string>;
}
export interface RegistryPolicy { allowedPermissions?: string[] }
export interface AuditEvent {
  at: string;
  action: string;
  serverId: string;
  details: Record<string, unknown>;
}

const refPattern = /^(?:env:[A-Za-z_][A-Za-z0-9_]*|secret:\/\/[A-Za-z0-9._/-]+)$/;

function validateServer(server: ServerDefinition): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(server.id)) throw new Error("server id must be 1-100 safe identifier characters");
  if (!server.name.trim() || !server.version.trim()) throw new Error("server name and version are required");
  if (!["stdio", "http"].includes(server.transport)) throw new Error("transport must be stdio or http");
  if (server.transport === "stdio" && !server.command) throw new Error("stdio servers require command");
  if (server.transport === "http" && (!server.url || !/^https?:\/\//.test(server.url))) throw new Error("http servers require an http(s) URL");
  if (!Array.isArray(server.permissions) || server.permissions.some(permission => !/^[a-z][a-z0-9:._-]*$/i.test(permission))) {
    throw new Error("permissions must be an array of named capabilities");
  }
  for (const [name, value] of Object.entries(server.credentialRefs ?? {})) {
    if (!name.trim() || !refPattern.test(value)) throw new Error(`Credential "${name}" must be a reference such as env:API_TOKEN or secret://team/key`);
  }
  const keys = Object.keys(server as unknown as Record<string, unknown>);
  if (keys.some(key => /^(?:credentials|password|token|secret)$/i.test(key))) {
    throw new Error("Plaintext credentials are not accepted; use credentialRefs with env: or secret:// references");
  }
  const executableFields = [server.command, server.url, ...(server.args ?? [])].filter((value): value is string => Boolean(value));
  if (executableFields.some(value =>
    /[a-z][a-z0-9+.-]*:\/\/[^/@\s:]*:(?!(?:\$\{[A-Za-z_]\w*\}|\$[A-Za-z_]\w*)@)[^/@\s]+@/i.test(value)
    ||
    /(?:password|token|secret|api[_-]?key|credential)\s*=\s*(?!\$\{?[A-Z_][A-Z0-9_]*\}?|env:[A-Z_])[^\s&]+/i.test(value)
    || /\b(?:Bearer\s+(?!\$\{?[A-Za-z_])\S+|sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|(?:xox[abeprs]|xapp)-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/.test(value)
  ) || (server.args ?? []).some((value, i, args) =>
    /^--(?:token|password|secret|api[_-]?key)$/i.test(value) && !/^(?:$|-|\$\{?[A-Za-z_]|env:|secret:\/\/)/.test(args[i + 1] ?? "")
  )) {
    throw new Error("Server command, arguments, and URL cannot contain plaintext credentials; use credentialRefs");
  }
}

export class McpRegistry {
  private readonly db: DatabaseSync;
  private readonly allowed: Set<string> | undefined;
  private readonly auditPath: string;
  constructor(dbPath: string, auditPath: string, policy: RegistryPolicy = {}) {
    this.auditPath = auditPath;
    if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
    mkdirSync(dirname(auditPath), { recursive: true });
    this.db = new DatabaseSync(dbPath, { timeout: 5000 });
    this.allowed = policy.allowedPermissions ? new Set(policy.allowedPermissions) : undefined;
    this.db.exec(`CREATE TABLE IF NOT EXISTS servers (
      id TEXT PRIMARY KEY, definition TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ); CREATE TABLE IF NOT EXISTS audit (
      seq INTEGER PRIMARY KEY, at TEXT NOT NULL, action TEXT NOT NULL, server_id TEXT NOT NULL, details TEXT NOT NULL
    );`);
  }

  register(server: ServerDefinition): void {
    validateServer(server);
    if (this.allowed && server.permissions.some(permission => !this.allowed!.has(permission))) {
      throw new Error("Server requests a permission blocked by registry policy");
    }
    const now = new Date().toISOString();
    this.db.prepare("INSERT INTO servers(id,definition,approved,created_at,updated_at) VALUES(?,?,0,?,?)")
      .run(server.id, JSON.stringify({
        id: server.id, name: server.name, version: server.version, transport: server.transport,
        ...(server.command ? { command: server.command } : {}),
        ...(server.args ? { args: server.args } : {}),
        ...(server.url ? { url: server.url } : {}),
        permissions: [...server.permissions],
        ...(server.credentialRefs ? { credentialRefs: server.credentialRefs } : {})
      }), now, now);
    this.record("register", server.id, { name: server.name, version: server.version, permissions: server.permissions });
  }

  update(server: ServerDefinition): void {
    validateServer(server);
    if (this.allowed && server.permissions.some(permission => !this.allowed!.has(permission))) {
      throw new Error("Server requests a permission blocked by registry policy");
    }
    if (!this.get(server.id)) throw new Error(`Unknown server: ${server.id}`);
    this.db.prepare("UPDATE servers SET definition=?,approved=0,updated_at=? WHERE id=?")
      .run(JSON.stringify({
        id: server.id, name: server.name, version: server.version, transport: server.transport,
        ...(server.command ? { command: server.command } : {}),
        ...(server.args ? { args: server.args } : {}),
        ...(server.url ? { url: server.url } : {}),
        permissions: [...server.permissions],
        ...(server.credentialRefs ? { credentialRefs: server.credentialRefs } : {})
      }), new Date().toISOString(), server.id);
    this.record("update", server.id, { version: server.version, permissions: server.permissions });
  }

  approve(id: string): void {
    const server = this.get(id);
    if (!server) throw new Error(`Unknown server: ${id}`);
    if (this.allowed && server.definition.permissions.some(permission => !this.allowed!.has(permission))) {
      throw new Error("Server permissions violate registry policy");
    }
    this.db.prepare("UPDATE servers SET approved=1,updated_at=? WHERE id=?").run(new Date().toISOString(), id);
    this.record("approve", id, { version: server.definition.version });
  }

  setVersion(id: string, version: string): void {
    if (!version.trim()) throw new Error("version is required");
    const found = this.get(id);
    if (!found) throw new Error(`Unknown server: ${id}`);
    const definition = { ...found.definition, version };
    this.db.prepare("UPDATE servers SET definition=?,approved=0,updated_at=? WHERE id=?")
      .run(JSON.stringify(definition), new Date().toISOString(), id);
    this.record("version-change", id, { version, approvalReset: true });
  }

  list(): Array<{ server: ServerDefinition; approved: boolean }> {
    const rows = this.db.prepare("SELECT definition,approved FROM servers ORDER BY id").all() as unknown as Array<{ definition: string; approved: number }>;
    return rows.map(row => ({ server: JSON.parse(row.definition) as ServerDefinition, approved: row.approved === 1 }));
  }

  get(id: string): { definition: ServerDefinition; approved: boolean } | undefined {
    const row = this.db.prepare("SELECT definition,approved FROM servers WHERE id=?").get(id) as { definition: string; approved: number } | undefined;
    return row ? { definition: JSON.parse(row.definition) as ServerDefinition, approved: row.approved === 1 } : undefined;
  }

  authorize(id: string, requestedPermissions: string[]): { allowed: boolean; reason?: string } {
    const server = this.get(id);
    if (!server) return { allowed: false, reason: "Server is not registered" };
    if (!server.approved) return { allowed: false, reason: "Server is not approved" };
    if (this.allowed && requestedPermissions.some(permission => !this.allowed!.has(permission))) {
      return { allowed: false, reason: "Requested permission is blocked by registry policy" };
    }
    const missing = requestedPermissions.filter(permission => !server.definition.permissions.includes(permission));
    return missing.length ? { allowed: false, reason: `Permissions not granted by server: ${missing.join(", ")}` } : { allowed: true };
  }

  audit(): AuditEvent[] {
    const rows = this.db.prepare("SELECT at,action,server_id AS serverId,details FROM audit ORDER BY seq").all() as unknown as Array<Omit<AuditEvent, "details"> & { details: string }>;
    return rows.map(row => ({ ...row, details: JSON.parse(row.details) as Record<string, unknown> }));
  }

  private record(action: string, serverId: string, details: Record<string, unknown>): void {
    const event: AuditEvent = { at: new Date().toISOString(), action, serverId, details };
    this.db.prepare("INSERT INTO audit(at,action,server_id,details) VALUES(?,?,?,?)")
      .run(event.at, event.action, event.serverId, JSON.stringify(event.details));
    appendFileSync(this.auditPath, `${JSON.stringify(event)}\n`, { mode: 0o600 });
  }

  close(): void { this.db.close(); }
}
