import { describe, expect, it } from 'vitest';
import { GET as getMcp, POST as postMcp } from '../src/app/api/v1/mcp/route';
import { POST as verifyAudit } from '../src/app/api/v1/audit/verify/route';
import { appendAuditEntry, serializeNdjson, verifyChain } from '../src/core/auditChain';
import { resetServerRuntime } from '../src/server/governorStore';
import type { AuditEntry } from '../src/core/types';

describe('HTTP routes', () => {
  it('returns pinned schemas and policy from MCP GET', async () => {
    resetServerRuntime();
    const response = await getMcp();
    const body = await response.json() as { schemaHashes: Record<string, string>; policy: { maxSingleTxCents: number } };
    expect(body.schemaHashes.wire_payout).toHaveLength(64);
    expect(body.policy.maxSingleTxCents).toBe(500_000);
  });

  it('accepts JSON-RPC POST and supports reset', async () => {
    resetServerRuntime();
    const request = new Request('http://localhost/api/v1/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', reset: true }),
    });
    const response = await postMcp(request);
    expect(response.status).toBe(200);
    const body = await response.json() as { jsonrpc: string; id: number; result: { tools: unknown[] } };
    expect(body.jsonrpc).toBe('2.0');
    expect(body.id).toBe(1);
    expect(Array.isArray(body.result.tools)).toBe(true);
  });

  it('returns the exact chain verdict for audit NDJSON', async () => {
    const entries: AuditEntry[] = [];
    appendAuditEntry(entries, {
      timestampMs: 1, eventType: 'TEST', sessionId: 's', verdict: 'ALLOW', reasonCode: 'ALLOWED',
      actionHash: 'a'.repeat(64), stateHashBefore: 'b'.repeat(64), stateHashAfter: 'b'.repeat(64), payload: {},
    });
    const response = await verifyAudit(new Request('http://localhost/api/v1/audit/verify', {
      method: 'POST', body: serializeNdjson(entries),
    }));
    expect(await response.json()).toEqual(verifyChain(entries));
  });
});