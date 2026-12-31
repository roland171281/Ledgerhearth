# Establish a Collaborative, Token-Efficient Agent Workflow

Status: OPEN
References: [AGENTS.md](../AGENTS.md), [Architecture](../docs/architecture.md),
[Development](../docs/development.md), [module boundaries ticket](2026-12-25-architektur-modulgrenzen.md),
[documentation standards ticket](2026-12-25-code-documentation-standards.md).

## Goal

Define a practical agent workflow for Ledgerhearth that supports collaboration
on suitable tasks and makes project context easy to find without repeatedly
loading the whole repository. Supplement the existing engineering rules; do not
replace them or assume that a single agent configuration fits every task.

## Proposed Roles and Collaboration

- **Coordinator:** Clarifies scope, identifies affected boundaries, delegates
  only when useful and permitted by the active environment, integrates results,
  runs appropriate verification, and reports outcomes and remaining risks.
- **Feature specialist:** Inspects and implements a scoped browser/editor,
  server/API, or database change while preserving the relevant module contracts.
- **Verification specialist:** Independently checks behavior, regression tests,
  error handling, and boundary cases; reports concrete evidence and gaps.
- **Architecture and documentation reviewer:** Reviews module responsibilities,
  import boundaries, shared-state ownership, documentation, and maintainability.

These are responsibilities, not a requirement to launch four agents. A single
agent can fill them for small tasks. For parallel work, define the deliverable,
relevant paths, constraints, and ownership up front; avoid simultaneous edits
to the same files or conflicting use of shared test environments. Establish a
short handoff format covering findings, changed files, tests, and unresolved
questions. The coordinator remains accountable for integration and final checks.

## Project Preparation

1. Inventory existing instructions, architecture and development guides,
   scripts, tests, and any supported agent mechanisms. Record precedence and
   supported tools; avoid assuming a vendor-specific feature exists everywhere.
2. Create a concise, maintained entry map from common tasks to authoritative
   files, subsystem boundaries, tests, and relevant documentation. Prefer links
   to existing sources over duplicated rules. Include browser ESM, server
   CommonJS, tenant scoping, PGlite/PostgreSQL, Electron, and MCP boundaries.
3. Define compact role instructions and task-specific context selection. Read
   only relevant files and targeted search results first, expanding as evidence
   requires. Do not trade away security, correctness, tests, or user constraints
   to reduce tokens. Keep generated context and dependency/vendor content out of
   prompts unless needed for the task.
4. Specify how to use isolated worktrees or explicit file ownership when
   parallel agents edit, how to handle shared services and credentials, and how
   to review and integrate changes. Never include secrets or user data in
   reusable prompts or shared agent artifacts.
5. Pilot the workflow on representative small and cross-cutting tasks. Compare
   against a single-agent baseline using the same acceptance criteria, recording
   relevant file discovery, tool calls, token usage where available, elapsed
   time, verification results, and defects found. If token counts are unavailable,
   report that limitation instead of inventing numbers.

## Acceptance Criteria

- Role responsibilities, delegation triggers, handoffs, integration, and
  escalation are documented with concrete examples and a single-agent fallback.
- A short project entry map points to current authoritative sources and targeted
  tests; owners and a maintenance process for keeping it current are defined.
- Agent guidance preserves `AGENTS.md`, user instructions, tool permissions,
  existing public imports, security boundaries, and shared-checkout rules.
- Representative pilot results and limitations are recorded; any claimed token
  or time improvement is supported by measurements rather than assumptions.
- New instructions and links are checked for consistency, stale references,
  missing context, and accidental exposure of secrets. No new runtime or build
  dependency is introduced without a documented need.
