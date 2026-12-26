<p align="center">
  <img src="https://raw.githubusercontent.com/LexKurion/.github/main/assets/icons/mcp-registry.svg" width="76" height="76" alt="MCP Registry icon" />
</p>

<h1 align="center">MCP Registry</h1>

<p align="center">Local approved catalog and auditable policy engine for MCP server definitions.</p>

<p align="center">
  <a href="https://github.com/LexKurion/mcp-registry/actions/workflows/ci.yml"><img src="https://github.com/LexKurion/mcp-registry/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://www.npmjs.com/package/@lexkurion/mcp-registry"><img src="https://img.shields.io/npm/v/@lexkurion/mcp-registry?style=flat-square&color=0ea5e9" alt="npm" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-10b981?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Node-%3E%3D22.18-1d4ed8?style=flat-square&logo=node.js&logoColor=white" alt="Node >=22.18" />
  <img src="https://img.shields.io/badge/Dependencies-0%20runtime-0f172a?style=flat-square" alt="Zero Dependencies" />
  <a href="https://github.com/sponsors/lexkurion"><img src="https://img.shields.io/badge/Sponsor-LexKurion-ea4aaa?style=flat-square&logo=githubsponsors&logoColor=white" alt="Sponsor LexKurion" /></a>
</p>

---


### Run instantly with `npx`

```bash
npx -y @lexkurion/mcp-registry --help
```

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

---

## Part of the LexKurion Open-Source Suite

Built by **[LexKurion Technology](https://lexkurion.com)** — zero-dependency, MIT-licensed production infrastructure.

- Browse all 12 tools: **[github.com/LexKurion](https://github.com/LexKurion)** · **[lexkurion.com/open-source.html](https://lexkurion.com/open-source.html)**
- Back ongoing maintenance: **[GitHub Sponsors](https://github.com/sponsors/lexkurion)**
