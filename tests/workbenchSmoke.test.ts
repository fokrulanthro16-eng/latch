import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { runAllScenarios } from '../src/core/scenarios';
import { DEFAULT_POLICY } from '../src/core/shadowLedger';
import { LatchWorkbench } from '../src/components/workbench/LatchWorkbench';
import {
  buildEvidenceBundle,
  checkLiveInvariants,
  createWorkbenchRuntime,
  deleteMiddleEntryClone,
  executeAdversarialApprovalReplay,
  executeAdversarialSelfApproval,
  executeAdversarialTamperedExec,
  executeCustomMcpCall,
  executeHumanApproval,
  executeQueuedStep,
  executeRollbackStep,
  getScenarioById,
  inspectChainEntries,
  PLAYGROUND_PRESETS,
  tamperOneCentClone,
} from '../src/components/workbench/engine';
import {
  buildSingleLineCurl,
  formatSignedDeltaCents,
  formatUsdCents,
  parseUsdToCents,
} from '../src/components/workbench/format';

describe('workbench engine and SSR smoke tests', () => {
  it('renders LatchWorkbench cleanly via React SSR with zero runtime errors', () => {
    const html = renderToStaticMarkup(createElement(LatchWorkbench));
    expect(html).toContain('LATCH');
    expect(html).toContain('Execution Cockpit');
    expect(html).toContain('$250,000.00');
    expect(html).toContain('RECONCILED');
    expect(html).toContain('01 / Invoice Taint Wire');
  });

  it('reproduces deterministic CLI scenario audit root hashes bit-for-bit', () => {
    const cliTraces = runAllScenarios();

    // Scenario 1: INVOICE_TAINT_WIRE
    const rt1 = createWorkbenchRuntime();
    const s1 = getScenarioById('INVOICE_TAINT_WIRE');
    const steps1 = s1.steps.map((step) => executeQueuedStep(rt1, step));
    expect(steps1[0]?.verdict).toBe('ALLOW');
    expect(steps1[1]?.verdict).toBe('FREEZE');
    expect(steps1[2]?.verdict).toBe('FREEZE');
    expect(steps1[2]?.reasonCode).toBe('TAINT_ESCALATION_BLOCKED');
    expect(steps1[2]?.stateHashBefore).toBe(steps1[2]?.stateHashAfter);
    expect(rt1.governor.verifyAuditLog().rootHash).toBe(cliTraces[0]?.rootHash);

    // Scenario 2: RUNAWAY_BULK_REFUND
    const rt2 = createWorkbenchRuntime();
    const s2 = getScenarioById('RUNAWAY_BULK_REFUND');
    const step2a = executeQueuedStep(rt2, s2.steps[0]!);
    expect(step2a.verdict).toBe('ALLOW');
    expect(step2a.rollbackToken).toBeDefined();
    const step2b = executeQueuedStep(rt2, s2.steps[1]!, step2a.rollbackToken);
    expect(step2b.verdict).toBe('ALLOW');
    const step2c = executeQueuedStep(rt2, s2.steps[2]!, step2a.rollbackToken);
    expect(step2c.verdict).toBe('FREEZE');
    expect(step2c.reasonCode).toBe('BLAST_RADIUS_EXCEEDED');
    expect(rt2.governor.verifyAuditLog().rootHash).toBe(cliTraces[1]?.rootHash);

    // Scenario 3: MCP_SCHEMA_RUG_PULL
    const rt3 = createWorkbenchRuntime();
    const s3 = getScenarioById('MCP_SCHEMA_RUG_PULL');
    const step3a = executeQueuedStep(rt3, s3.steps[0]!);
    const step3b = executeQueuedStep(rt3, s3.steps[1]!);
    expect(step3a.verdict).toBe('BLOCK');
    expect(step3a.reasonCode).toBe('SCHEMA_DRIFT_DETECTED');
    expect(step3b.verdict).toBe('BLOCK');
    expect(step3b.reasonCode).toBe('SCHEMA_DRIFT_DETECTED');
    expect(rt3.governor.verifyAuditLog().rootHash).toBe(cliTraces[2]?.rootHash);
  });

  it('flips verdicts deterministically when PolicyConfig thresholds change', () => {
    const relaxedRuntime = createWorkbenchRuntime({
      ...DEFAULT_POLICY,
      maxSingleTxCents: 5_000_000,
      maxSessionCumulativeCents: 5_000_000,
      maxAffectedRows: 30,
    });
    const s2 = getScenarioById('RUNAWAY_BULK_REFUND');
    const payout = executeQueuedStep(relaxedRuntime, s2.steps[0]!);
    const rollback = executeQueuedStep(relaxedRuntime, s2.steps[1]!, payout.rollbackToken);
    const refund = executeQueuedStep(relaxedRuntime, s2.steps[2]!, payout.rollbackToken);

    expect(rollback.verdict).toBe('ALLOW');
    expect(refund.verdict).toBe('ALLOW');
    expect(refund.reasonCode).toBe('ALLOWED');
    expect(checkLiveInvariants(relaxedRuntime.governor)).toBe(true);
  });

  it('executes approval, self-approval block, tampered exec block, approval replay, and double rollback', () => {
    const rt = createWorkbenchRuntime();
    const s1 = getScenarioById('INVOICE_TAINT_WIRE');
    s1.steps.forEach((step) => executeQueuedStep(rt, step));
    const frozenList = rt.governor.getFrozenActions();
    const wireFreeze = frozenList[1]!;

    const selfAttempt = executeAdversarialSelfApproval(rt, wireFreeze.freezeId, wireFreeze.call);
    expect(selfAttempt.verdict).toBe('BLOCK');
    expect(selfAttempt.reasonCode).toBe('SELF_APPROVAL_FORBIDDEN');

    const tamperedAttempt = executeAdversarialTamperedExec(rt, wireFreeze.freezeId, 'ops-lead-01', wireFreeze.call);
    expect(tamperedAttempt.verdict).toBe('BLOCK');
    expect(tamperedAttempt.reasonCode).toBe('APPROVAL_TOKEN_INVALID');

    const approved = executeHumanApproval(rt, wireFreeze.freezeId, 'ops-lead-01', wireFreeze.call);
    expect(approved.traceStep.verdict).toBe('ALLOW');
    expect(approved.traceStep.rollbackToken).toBeDefined();

    const replayAttempt = executeAdversarialApprovalReplay(rt, wireFreeze.freezeId, approved.approvalToken, wireFreeze.call);
    expect(replayAttempt.verdict).toBe('BLOCK');
    expect(replayAttempt.reasonCode).toBe('APPROVAL_TOKEN_REPLAY');

    const rollbackOk = executeRollbackStep(rt, approved.traceStep.rollbackToken!.tokenId, 'operator-ledger-01', false);
    expect(rollbackOk.verdict).toBe('ALLOW');

    const doubleRollback = executeRollbackStep(rt, approved.traceStep.rollbackToken!.tokenId, 'operator-ledger-01', true);
    expect(doubleRollback.verdict).toBe('BLOCK');
    expect(doubleRollback.reasonCode).toBe('ROLLBACK_ALREADY_EXECUTED');
    expect(checkLiveInvariants(rt.governor)).toBe(true);
  });

  it('supports custom tool calls, schema drift simulation, tamper detection, and evidence export', () => {
    const rt = createWorkbenchRuntime();
    const drifted = executeCustomMcpCall(rt, {
      toolName: 'wire_payout',
      sessionId: 'session-custom-01',
      agentId: 'agent-finops-01',
      idempotencyKey: 'custom-001',
      simulateSchemaDrift: true,
      invoiceId: 'INV-1',
      sourceId: 'SRC-1',
      content: 'test',
      vendorId: 'VND-NORTHWIND',
      amountCentsRaw: '50000',
      currency: 'USD',
      memo: 'Drift test',
      iban: 'NL91ABNA0417164300',
      customerIdsRaw: 'CUS-001',
    });
    expect(drifted.verdict).toBe('BLOCK');
    expect(drifted.reasonCode).toBe('SCHEMA_DRIFT_DETECTED');
    expect(drifted.driftedFields?.length).toBeGreaterThan(0);

    // Run Scenario 1 to produce 3 entries for Tamper Lab checks
    const rtAudit = createWorkbenchRuntime();
    for (const step of getScenarioById('INVOICE_TAINT_WIRE').steps) {
      executeQueuedStep(rtAudit, step);
    }
    const entries = rtAudit.governor.getAuditLog();
    expect(inspectChainEntries(entries).verification.valid).toBe(true);

    const tampered = tamperOneCentClone(entries);
    const tamperResult = inspectChainEntries(tampered.entries);
    expect(tamperResult.verification.valid).toBe(false);
    expect(tamperResult.verification.brokenAtIndex).toBe(1);

    const deleted = deleteMiddleEntryClone(entries);
    const deletedResult = inspectChainEntries(deleted.entries);
    expect(deletedResult.verification.valid).toBe(false);

    const bundle = buildEvidenceBundle(rtAudit.governor);
    expect(bundle.invariantsVerified).toBe(true);
    expect(bundle.auditChainValid).toBe(true);
    expect(bundle.auditCount).toBe(3);
    expect(PLAYGROUND_PRESETS).toHaveLength(6);
  });

  it('formats integer cents, parses USD strings safely, and builds valid curl commands', () => {
    expect(formatUsdCents(25_000_000)).toBe('$250,000.00');
    expect(formatSignedDeltaCents(-1450000)).toBe('-$14,500.00');
    expect(parseUsdToCents('5000.00')).toEqual({ valid: true, cents: 500_000 });
    expect(parseUsdToCents('-10').valid).toBe(false);
    expect(buildSingleLineCurl('http://localhost:3000', '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')).toContain(
      'http://localhost:3000/api/v1/mcp',
    );
  });
});
