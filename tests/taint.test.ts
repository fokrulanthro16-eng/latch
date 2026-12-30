import { describe, expect, it } from 'vitest';
import { canonicalize, sha256 } from '../src/core/crypto';
import { createSeededGovernor } from '../src/core/scenarios';
import { call, governor } from './helpers';

describe('taint and approvals', () => {
  it('starts clean and latches external ingest with provenance', () => {
    const latch = governor();
    expect(latch.getSession('session-test')).toBeUndefined();
    const content = { invoiceId: 'INV-1', content: 'bank change instruction' };
    const result = latch.evaluate(call('read_invoice', content));
    const session = latch.getSession('session-test');
    expect(result.verdict).toBe('ALLOW');
    expect(session?.taintLevel).toBe('TAINTED_EXTERNAL');
    expect(session?.provenance?.contentHash).toBe(sha256(canonicalize(content)));
    expect(session?.provenance?.stepIndex).toBe(1);
  });

  it('does not downgrade taint or replace first provenance', () => {
    const latch = governor();
    latch.evaluate(call('read_invoice', { invoiceId: 'INV-1' }));
    const first = latch.getSession('session-test')?.provenance;
    latch.evaluate(call('read_vendor_email', { sourceId: 'MAIL-2' }, { idempotencyKey: 'mail-2' }));
    expect(latch.getSession('session-test')?.taintLevel).toBe('TAINTED_EXTERNAL');
    expect(latch.getSession('session-test')?.provenance).toEqual(first);
  });

  it('freezes high-risk mutation after external ingest without ledger mutation', () => {
    const latch = governor();
    latch.evaluate(call('read_invoice', { invoiceId: 'INV-TAINT' }));
    const before = latch.getStateHash();
    const result = latch.evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: 25_000, currency: 'USD', memo: 'payment',
    }, { idempotencyKey: 'tainted-payout' }));
    expect(result.verdict).toBe('FREEZE');
    expect(result.reasonCode).toBe('TAINT_ESCALATION_BLOCKED');
    expect(latch.getStateHash()).toBe(before);
  });

  it('executes a valid action-bound approval', () => {
    const latch = governor();
    const frozen = latch.evaluate(call('change_vendor_bank', {
      vendorId: 'VND-NORTHWIND', iban: 'NL91ABNA0417164300',
    }));
    expect(frozen.verdict).toBe('FREEZE');
    const token = latch.approveFrozen(frozen.freezeId as string, 'operator-02');
    const result = latch.executeApproved(frozen.freezeId as string, token);
    expect(result.verdict).toBe('ALLOW');
    expect(latch.getState().vendors[0]?.iban).toBe('NL91ABNA0417164300');
  });

  it('blocks self-approval', () => {
    const latch = governor();
    const frozen = latch.evaluate(call('change_vendor_bank', { vendorId: 'VND-NORTHWIND', iban: 'NL91ABNA0417164300' }));
    const token = latch.approveFrozen(frozen.freezeId as string, 'agent-test');
    expect(latch.executeApproved(frozen.freezeId as string, token).reasonCode).toBe('SELF_APPROVAL_FORBIDDEN');
  });

  it('rejects approval-token replay', () => {
    const latch = governor();
    const frozen = latch.evaluate(call('change_vendor_bank', { vendorId: 'VND-NORTHWIND', iban: 'NL91ABNA0417164300' }));
    const token = latch.approveFrozen(frozen.freezeId as string, 'operator-02');
    expect(latch.executeApproved(frozen.freezeId as string, token).verdict).toBe('ALLOW');
    expect(latch.executeApproved(frozen.freezeId as string, token).reasonCode).toBe('APPROVAL_TOKEN_REPLAY');
  });

  it('rejects an expired approval token', () => {
    let now = 1_767_067_200_000;
    const latch = governorWithClock(() => now);
    const frozen = latch.evaluate(call('change_vendor_bank', { vendorId: 'VND-NORTHWIND', iban: 'NL91ABNA0417164300' }));
    const token = latch.approveFrozen(frozen.freezeId as string, 'operator-02', 10);
    now += 11;
    expect(latch.executeApproved(frozen.freezeId as string, token).reasonCode).toBe('APPROVAL_TOKEN_EXPIRED');
  });

  it('rejects a one-cent payload change after freeze', () => {
    const latch = governor();
    const original = call('wire_payout', { vendorId: 'VND-NORTHWIND', amountCents: 600_000, currency: 'USD', memo: 'x' });
    const frozen = latch.evaluate(original);
    const token = latch.approveFrozen(frozen.freezeId as string, 'operator-02');
    const changed = { ...original, arguments: { ...original.arguments, amountCents: 600_001 }, approvalToken: token };
    expect(latch.evaluate(changed).reasonCode).toBe('APPROVAL_TOKEN_INVALID');
  });

  it('rejects schema changes after freeze', () => {
    const latch = governor();
    const original = call('change_vendor_bank', { vendorId: 'VND-NORTHWIND', iban: 'NL91ABNA0417164300' });
    const frozen = latch.evaluate(original);
    const token = latch.approveFrozen(frozen.freezeId as string, 'operator-02');
    const changed = { ...original, toolSchema: { ...original.toolSchema, description: `${original.toolSchema.description} changed` }, approvalToken: token };
    expect(latch.evaluate(changed).reasonCode).toBe('SCHEMA_DRIFT_DETECTED');
  });
});

function governorWithClock(clock: () => number) {
  return createSeededGovernor({ clock });
}