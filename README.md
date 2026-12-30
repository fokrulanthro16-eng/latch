# Latch

Deterministic pre-commit execution governor and MCP JSON-RPC 2.0 interceptor for financial AI agents.
Every tool call passes a 5-stage fail-closed verification pipeline over safe integer USD cents before touching the double-entry ledger.

## Live Demo

- Production URL: https://latch-green.vercel.app

## Architecture: 5-Stage Fail-Closed Pipeline

```text
MCP JSON-RPC 2.0 (tools/list | tools/call)
   |
   v
[01] Input / IBAN / Replay Guard ----(BLOCK)----> Live State Hash Unchanged
   |  (integer cents, ISO 13616 Mod-97, idempotencyKey)
   v
[02] SHA-256 Schema Pin -------------(BLOCK)----> SCHEMA_DRIFT_DETECTED / UNREGISTERED_TOOL
   |  (canonical JSON digest vs. SchemaPinRegistry)
   v
[03] Shadow-State Dry-Run -----------(BLOCK)----> INVARIANT_VIOLATION / ACCOUNT_NOT_FOUND
   |  (deep-cloned ledger simulation, blast radius & diff)
   v
[04] Taint Lattice & Policy Gate ----(FREEZE)---> Pending FrozenAction (ApprovalToken required)
   |  (monotonic TAINTED_EXTERNAL, bank-change & limit checks)
   v
[05] Atomic Commit & Audit Append ---(ALLOW)----> Balanced DR/CR Journal + RollbackToken + SHA-256 Chain
```

## Verified Metrics

- `136` deterministic tests passing across `13` test suites (`vitest run`), including a `500`-operation seeded invariant fuzz suite (`tests/invariant-fuzz.test.ts`).
- `0` external runtime dependencies and `0` Node-only imports inside `src/core/` (enforced by `tests/coreIsolation.test.ts`).
- Pure TypeScript canonical JSON serializer and SHA-256 implementation shared identically across CLI, browser workbench, Vitest, and Next.js Route Handlers.

## Workbench Views

- **Execution Cockpit & Taint Freeze** — `01 / Invoice Taint Wire` trace, 5-stage gate inspection, blast-radius meters, shadow diff, and live `SELF_APPROVAL_FORBIDDEN` / `APPROVAL_TOKEN_INVALID` adversarial proofs:

  ![Execution Cockpit Taint Freeze](docs/screenshots/01-execution-cockpit-taint-freeze.png)

- **Compensating Rollback & Blast Radius** — `02 / Runaway Bulk Refund` executing a `$1,200.00` payout reversal (`COMPENSATING_REVERSAL`) before freezing a 25-row `$36,000.00` refund:

  ![Compensating Rollback and Blast Radius](docs/screenshots/02-compensating-rollback-blast-radius.png)

- **Audit Chain & Tamper Lab** — 1-cent payload tamper injection flagged at the exact broken index with Stored vs. Recomputed SHA-256 verification and `POST /api/v1/audit/verify` response:

  ![Audit Chain and Tamper Lab](docs/screenshots/03-audit-tamper-lab.png)

- **MCP JSON-RPC 2.0 Playground** — Live HTTP `POST /api/v1/mcp` execution with structured JSON-RPC 2.0 response and synced terminal `curl` command:

  ![MCP JSON-RPC 2.0 Playground](docs/screenshots/04-mcp-jsonrpc-playground.png)

- **Schema Registry & Threat Boundaries** — Canonical SHA-256 schema pins, hard deterministic guarantees, explicit non-goals, and reproducible verification commands:

  ![Schema Registry and Threat Boundaries](docs/screenshots/05-schema-registry-threat-model.png)

## Quickstart

```bash
npm install
npm run typecheck
npm test
npm run verify
npm run verify-log -- .latch/audit-sample.ndjson
npm run dev
```

Opening `http://localhost:3000/` drops directly into the live workbench (keyboard shortcuts `1`–`4` switch tabs, `N` steps the active scenario, `R` resets the active governor).

### HTTP Endpoints (`curl`)

`GET /api/v1/mcp` returns pinned schema hashes and active policy thresholds:

```bash
curl -s http://localhost:3000/api/v1/mcp
```

`POST /api/v1/mcp` evaluates JSON-RPC 2.0 `tools/list` and `tools/call` frames (`"reset": true` re-initializes process-local state):

```bash
curl -s -X POST http://localhost:3000/api/v1/mcp -H "content-type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"wire_payout","arguments":{"vendorId":"VND-HELIOS-CLOUD","amountCents":120000,"currency":"USD","memo":"Quickstart payout"},"_meta":{"sessionId":"quickstart-01","agentId":"agent-finops-01","idempotencyKey":"qs-001"}}}'
```

`POST /api/v1/audit/verify` verifies raw NDJSON audit exports against the hash chain:

```bash
curl -s -X POST http://localhost:3000/api/v1/audit/verify -H "content-type: application/x-ndjson" --data-binary @.latch/audit-sample.ndjson
```

The HTTP routes are an unauthenticated test surface; runtime state is process-local and non-durable.

## Documentation & Threat Model

- Engineering pitch deck (9 slides, 16:9 PDF): [docs/Latch_Pitch_Deck.pdf](docs/Latch_Pitch_Deck.pdf)
- Security guarantees, trust assumptions, and explicit non-goals: [THREAT_MODEL.md](THREAT_MODEL.md)
- Architectural decisions (integer cents, pure TS SHA-256, monotonic taint lattice, bound approvals, compensating reversals): [docs/DECISIONS.md](docs/DECISIONS.md)

## Third-Party Open-Source Credits

`src/core/` has zero external runtime dependencies. The web workbench, test harness, and CLI runner build on the following open-source packages:

- [Next.js](https://nextjs.org/) (`15.5.9`) — App Router framework and HTTP route handlers
- [React](https://react.dev/) (`19.1.4`) — UI rendering library
- [Tailwind CSS](https://tailwindcss.com/) (`3.4.17`) — Utility-first styling
- [TypeScript](https://www.typescriptlang.org/) (`5.9.2`) — Strict static type checking
- [Vitest](https://vitest.dev/) (`3.2.4`) — Deterministic unit, SSR, and fuzz test runner
- [tsx](https://github.com/privatenumber/tsx) (`4.23.18`) — TypeScript execution for `scripts/latch-cli.ts`

## License

MIT — see [LICENSE](LICENSE).
