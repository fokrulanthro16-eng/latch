# Decisions

## ADR-001: Integer minor units and a closed double-entry ledger

All amounts are safe integer USD cents. Balances use a debit-normal sign convention: debits add to an account and credits subtract. Every payout or refund credits operating cash and debits its clearing account, preserving the sum across the closed chart. Reversals append opposite postings.

## ADR-002: Pure TypeScript SHA-256

The core implements synchronous SHA-256 over `TextEncoder` UTF-8 bytes. It has no Node crypto dependency, so canonical hashes have the same implementation in the browser, CLI, tests, and routes.

## ADR-003: Monotonic taint lattice

External ingest moves a session from `CLEAN` to `TAINTED_EXTERNAL` and records first-source provenance. Agent calls cannot clear it. Prompt inspection is not a control: the input is treated as untrusted regardless of what it says.

## ADR-004: Action- and schema-bound single-use approvals

Approval digests bind the freeze, session, action hash, schema hash, approver, and expiry. The approver must differ from the calling agent. Tokens are issued and tracked by the governor and consumed once. The digest is an integrity binding inside the process, not an external signature.

## ADR-005: Compensating journal reversals

Committed entries are immutable. Rollback posts opposite journal legs and marks its token spent; it never deletes or edits the original movement.