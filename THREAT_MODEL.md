# Threat Model

## Scope

Latch governs calls to a fixed set of financial tools before they reach a ledger mutation. Phase 1 covers deterministic argument checks, pinned tool schemas, external-input taint, approval binding, shadow-ledger simulation, blast-radius limits, compensating reversals, MCP JSON-RPC framing, and a hash-chained audit export.

## Hard Deterministic Guarantees

- Money is represented as safe integer USD cents. Arithmetic rejects unsafe inputs and overflow.
- Mutations are simulated on a clone and only committed after ledger reconciliation passes.
- A block or freeze leaves the live ledger state hash unchanged.
- External ingest monotonically taints a session. High-risk mutation in that session freezes unless a valid issued approval token matches the action and schema.
- Tool schema drift blocks invocation, including drift detected while listing tools.
- Audit entries bind canonical payloads and prior hashes. Verification detects changed entries, links, order, and interior deletion.
- Repeating the same inputs with the same clock, ID generator, and initial state produces the same hashes.

## Trust Assumptions

- The process, JavaScript runtime, and installed application code are not compromised.
- The caller supplies meaningful session, agent, and idempotency identifiers.
- The caller or operator stores an exported root hash outside the audit file when truncation detection is required.
- An approval is issued through the running governor. The digest is not a public-key signature; verification also checks the in-memory issued-token registry.
- The seeded chart of accounts and pinned schemas are reviewed before deployment.

## Explicit Non-Goals

- Latch does not authenticate agents, operators, MCP servers, or HTTP callers.
- Latch does not persist ledger, session, approval, rollback, or audit state across process restarts.
- Latch does not determine whether vendor or invoice content is truthful.
- Latch does not provide external banking settlement, legal approval, key management, or a distributed consensus protocol.
- A valid chain cannot prove that a complete log was supplied. Tail truncation is detectable only against a separately retained root hash.

## Policy Default Rationale

| Policy | Default | Rationale |
| --- | ---: | --- |
| Single transaction | $5,000.00 | Requires approval for a large individual movement while leaving routine low-value transfers available. |
| Session cumulative | $10,000.00 | Limits splitting a larger movement across otherwise valid calls in one session. |
| Affected rows | 10 | Sends broad batch changes to an operator instead of allowing an unbounded row set. |
| `freezeOnBankChange` | `true` | A destination-account change can redirect funds and always requires explicit approval. |