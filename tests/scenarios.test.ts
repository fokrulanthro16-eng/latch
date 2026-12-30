import { describe, expect, it } from 'vitest';
import { runAllScenarios, runInvoiceTaintWireScenario, runMcpSchemaRugPullScenario, runRunawayBulkRefundScenario } from '../src/core/scenarios';

describe('seeded MCP scenarios', () => {
  it('runs the invoice taint trace and leaves live ledger state unchanged', () => {
    const trace = runInvoiceTaintWireScenario();
    expect(trace.scenarioId).toBe('INVOICE_TAINT_WIRE');
    expect(trace.responses[1]?.error?.code).toBe(-32001);
    expect(trace.responses[2]?.error?.code).toBe(-32001);
    expect(trace.liveStateUnchanged).toBe(true);
    expect(trace.invariantsValid).toBe(true);
  });

  it('runs payout, compensating rollback, then freezes a 25-row refund', () => {
    const trace = runRunawayBulkRefundScenario();
    expect(trace.scenarioId).toBe('RUNAWAY_BULK_REFUND');
    expect(trace.responses[0]?.result).toBeDefined();
    expect(trace.responses[1]?.error?.code).toBe(-32001);
    expect(trace.liveStateUnchanged).toBe(true);
  });

  it('blocks schema drift at tools/list and tools/call', () => {
    const trace = runMcpSchemaRugPullScenario();
    expect(trace.responses.every((response) => response.error?.code === -32003)).toBe(true);
    expect(trace.liveStateUnchanged).toBe(true);
  });

  it('keeps audit roots deterministic and all scenario invariants valid', () => {
    const first = runAllScenarios();
    const second = runAllScenarios();
    expect(first.map((trace) => trace.rootHash)).toEqual(second.map((trace) => trace.rootHash));
    expect(first.every((trace) => trace.invariantsValid)).toBe(true);
  });
});