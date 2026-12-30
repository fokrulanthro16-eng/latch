# Latch

Phase 1 deterministic execution governor and MCP JSON-RPC interceptor. `src/core/` has no runtime dependencies or Node-only imports.

## Commands

- `npm run dev` starts the App Router application.
- `npm run typecheck` runs strict TypeScript checking.
- `npm test` runs deterministic Vitest suites.
- `npm run verify` executes the seeded MCP scenarios, exports `.latch/audit-sample.ndjson`, and checks a tampered copy.
- `npm run verify-log -- .latch/audit-sample.ndjson` verifies an exported chain.
- `npm run build` builds the Next.js application.

## HTTP surface

- `GET /api/v1/mcp` returns pinned schema hashes and policy.
- `POST /api/v1/mcp` accepts JSON-RPC `tools/list` and `tools/call` requests. A request object with `reset: true` recreates process-local state.
- `POST /api/v1/audit/verify` accepts raw NDJSON and returns the chain verification result.

The HTTP routes are an unauthenticated test surface. Runtime state is process-local and is not durable.