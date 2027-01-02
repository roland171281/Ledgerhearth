# Ledgerhearth documentation

This directory contains the canonical documentation. The top-level
[README](../README.md) is the product landing page; details live here.

## Choose a path

### I want to run it locally

1. [Getting started](getting-started.md) — install, start, run tests.
2. [Architecture](architecture.md) — understand what you are running.
3. [Troubleshooting](troubleshooting.md) — if something does not start.

### I want to operate it in production

1. [Operations](operations.md) — Podman, Traefik, env vars, deploy, backup.
2. [Security](security.md) — proxy trust, cookies, tokens, rate limits.
3. [Troubleshooting](troubleshooting.md) — SSE, TLS, database, login issues.

### I want to develop on it

1. [Getting started](getting-started.md) — local setup and test runner.
2. [Architecture](architecture.md) — layers and module boundaries.
3. [Development](development.md) — conventions and recipes.
4. [API](api.md) — REST endpoints and SSE.

### I want to connect an AI client

1. [MCP](mcp.md) — token, `mcp.json`, tool reference.
2. [API](api.md) — REST fallback for custom integrations.

### I want to use the desktop app

- [Desktop](desktop.md) — Electron client, connect dialog, Windows build.

### I want to use the app

- [Using Ledgerhearth](using-ledgerhearth.md) — global and project-scoped search,
  rich-text formatting, project pages and outlines, sharing, internal links,
  backlinks and Mermaid diagrams.

### I want to understand the long-term direction

- [Vision](vision.md) — product thesis, target architecture, guardrails, horizons.

## Document map

| File | Purpose |
|---|---|
| [getting-started.md](getting-started.md) | Local development quick start, tests, CI |
| [architecture.md](architecture.md) | Frontend/backend layers, request and sync flows |
| [development.md](development.md) | Conventions, adding views/routes/migrations, testing |
| [operations.md](operations.md) | Production deployment, configuration, deploy/update/backup |
| [security.md](security.md) | Authentication, sessions, tokens, rate limits, proxy trust |
| [mcp.md](mcp.md) | MCP setup and tool reference |
| [desktop.md](desktop.md) | Electron thin client and packaging |
| [keyboard.md](keyboard.md) | Keyboard shortcuts, command palette and focus rules |
| [using-ledgerhearth.md](using-ledgerhearth.md) | User workflows for search, the editor, project pages, outlines and sharing |
| [api.md](api.md) | REST API, error codes, SSE events |
| [migration-json.md](migration-json.md) | Import the legacy local `data.json` |
| [troubleshooting.md](troubleshooting.md) | Symptom → cause → fix |
| [vision.md](vision.md) | Long-term platform vision, guardrails and horizons |
| [adr/0001-canonical-document-format.md](adr/0001-canonical-document-format.md) | Canonical Block-AST document format, derived views and page OCC |

## Documentation rules

- **One topic, one canonical file.** Do not duplicate operations or security
  details in the README.
- **Docs are English.** The application UI is German-first with English
  translations; code comments are English.
- **Commands must be runnable.** Prefer copy-paste blocks over prose.
- **Update docs in the same change as code.** API, environment, and architecture
  changes are incomplete without a docs update.
- **Reference data has one source.** Environment variables live in
  `.env.example`; MCP tools live in `mcp/tools.js`; API error codes live in
  `server/errors.js`.
