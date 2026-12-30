import { describe, expect, it } from 'vitest';
import { appendAuditEntry, parseNdjson, serializeNdjson, verifyChain } from '../src/core/auditChain';
import type { AuditEntry } from '../src/core/types';

function makeLog(): AuditEntry[] {
  const entries: AuditEntry[] = [];
  appendAuditEntry(entries, {
    timestampMs: 100,
    eventType: 'TOOL_CALL',
    sessionId: 'session-a',
    verdict: 'ALLOW',
    reasonCode: 'ALLOWED',
    actionHash: 'a'.repeat(64),
    stateHashBefore: 'b'.repeat(64),
    stateHashAfter: 'c'.repeat(64),
    payload: { amountCents: 500 },
  });
  appendAuditEntry(entries, {
    timestampMs: 101,
    eventType: 'TOOL_CALL',
    sessionId: 'session-a',
    verdict: 'BLOCK',
    reasonCode: 'INVALID_INPUT',
    actionHash: 'd'.repeat(64),
    stateHashBefore: 'c'.repeat(64),
    stateHashAfter: 'c'.repeat(64),
    payload: { amountCents: 1 },
  });
  return entries;
}

describe('audit hash chain', () => {
  it('verifies genesis and empty log', () => {
    expect(verifyChain([])).toMatchObject({ valid: true, checkedCount: 0, rootHash: '0'.repeat(64) });
    expect(verifyChain(makeLog()).valid).toBe(true);
  });

  it('round-trips through NDJSON', () => {
    const entries = makeLog();
    expect(parseNdjson(serializeNdjson(entries))).toEqual(entries);
  });

  it('detects a one-cent payload change at exact index', () => {
    const entries = structuredClone(makeLog());
    const second = entries[1];
    if (second === undefined || typeof second.payload !== 'object' || second.payload === null) throw new Error('Missing test entry');
    (second.payload as { amountCents: number }).amountCents = 2;
    expect(verifyChain(entries)).toMatchObject({ valid: false, brokenAtIndex: 1 });
  });

  it('detects previous-hash tampering', () => {
    const entries = structuredClone(makeLog());
    const second = entries[1];
    if (second === undefined) throw new Error('Missing test entry');
    second.prevHash = 'f'.repeat(64);
    expect(verifyChain(entries)).toMatchObject({ valid: false, brokenAtIndex: 1 });
  });

  it('detects deletion and reordering', () => {
    const entries = makeLog();
    expect(verifyChain([entries[1] as AuditEntry])).toMatchObject({ valid: false, brokenAtIndex: 0 });
    expect(verifyChain([...entries].reverse())).toMatchObject({ valid: false, brokenAtIndex: 0 });
  });

  it('produces the same root for independent identical logs', () => {
    expect(verifyChain(makeLog()).rootHash).toBe(verifyChain(makeLog()).rootHash);
  });
});