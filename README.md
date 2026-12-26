# MCP Registry

A local/private catalog for MCP server definitions with explicit approval, version-change approval resets, capability checks, credential references, and SQLite plus JSONL audit history. Credentials are never stored: references must use `env:NAME` or `secret://path`.

## Install

```sh
npm install
npm run build
```

Run directly after building with `node bin/mcp-registry.ts`. Data defaults to `.mcp-registry/catalog.sqlite` and `.mcp-registry/audit.jsonl`.

## Usage

```sh
mcp-registry register server.json
mcp-registry update revised-server.json
mcp-registry approve docs
mcp-registry check docs --permissions resources:read,tools:search --json
mcp-registry list
mcp-registry audit
```

Each registry event is persisted in SQLite and appended as one JSON object per line to the audit file. `update` accepts a complete replacement definition and revokes approval; version changes also revoke approval. A `check` denied by registry policy exits `1`.

## Configuration

Server definition example:

```json
{
  "id": "docs",
  "name": "Documentation",
  "version": "1.2.0",
  "transport": "stdio",
  "command": "node",
  "args": ["server.js"],
  "permissions": ["resources:read"],
  "credentialRefs": { "apiKey": "env:DOCS_API_KEY" }
}
```

Optional policy JSON can restrict the permission vocabulary: `{ "allowedPermissions": ["resources:read"] }`. Changing a version revokes approval until reviewed again.

## Roadmap

- Signed catalog bundles and policy inheritance
- Secret-manager integrations for references
- Remote team catalog synchronization
