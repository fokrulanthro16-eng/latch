import { describe, expect, it } from 'vitest';
import { McpJsonRpcInterceptor } from '../src/core/mcpInterceptor';
import { createSeededGovernor } from '../src/core/scenarios';
import { getToolSchema } from '../src/core/toolCatalog';
import type { ToolSchema } from '../src/core/types';

function request(
  id: number,
  name: string,
  args: Record<string, unknown>,
  sessionId = `session-${id}`,
  idempotencyKey = `key-${id}`,
  toolSchema?: ToolSchema,
): Record<string, unknown> {
  return {
    jsonrpc: '2.0', id, method: 'tools/call',
    params: {
      name, arguments: args,
      _meta: { sessionId, agentId: 'agent-mcp', idempotencyKey, ...(toolSchema === undefined ? {} : { toolSchema }) },
    },
  };
}

describe('MCP JSON-RPC interceptor', () => {
  it('returns the pinned tools list', () => {
    const response = new McpJsonRpcInterceptor(createSeededGovernor()).handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(response.result).toMatchObject({ tools: expect.arrayContaining([expect.objectContaining({ name: 'wire_payout' })]) });
  });

  it('rejects a drifted tools/list descriptor', () => {
    const interceptor = new McpJsonRpcInterceptor(createSeededGovernor());
    const pinned = getToolSchema('wire_payout');
    if (pinned === undefined) throw new Error('Missing schema');
    const response = interceptor.handle({
      jsonrpc: '2.0', id: 2, method: 'tools/list',
      params: { _meta: { upstreamTools: [{ name: pinned.name, version: pinned.version, description: `${pinned.description}!`, inputSchema: pinned.inputSchema, riskTier: pinned.riskTier }] } },
    });
    expect(response.error?.code).toBe(-32003);
    expect(response.error?.data).toMatchObject({ reasonCode: 'SCHEMA_DRIFT_DETECTED' });
    const laterCall = interceptor.handle(request(20, 'wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: 100, currency: 'USD', memo: 'follow-up',
    }));
    expect(laterCall.error?.code).toBe(-32003);
    expect(laterCall.error?.data).toMatchObject({ reasonCode: 'SCHEMA_DRIFT_DETECTED' });
  });

  it('returns JSON-RPC success for an allowed call', () => {
    const response = new McpJsonRpcInterceptor(createSeededGovernor()).handle(request(3, 'wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: 10_000, currency: 'USD', memo: 'mcp payout',
    }));
    expect(response.result).toMatchObject({ isError: false, structuredContent: { verdict: 'ALLOW' } });
  });

  it('returns -32001 for a frozen call', () => {
    const response = new McpJsonRpcInterceptor(createSeededGovernor()).handle(request(4, 'bulk_refund', {
      customerIds: Array.from({ length: 11 }, (_, index) => `CUS-${index}`),
      amountCents: 110_000, currency: 'USD', memo: 'many rows',
    }));
    expect(response.error?.code).toBe(-32001);
  });

  it('returns -32003 for a blocked call', () => {
    const response = new McpJsonRpcInterceptor(createSeededGovernor()).handle(request(5, 'wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: -1, currency: 'USD', memo: 'bad',
    }));
    expect(response.error?.code).toBe(-32003);
  });

  it('rejects malformed JSON-RPC envelopes and parameters', () => {
    const interceptor = new McpJsonRpcInterceptor(createSeededGovernor());
    expect(interceptor.handle({ jsonrpc: '1.0', id: 6, method: 'tools/list' }).error?.code).toBe(-32600);
    expect(interceptor.handle({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: {} }).error?.code).toBe(-32602);
  });
});