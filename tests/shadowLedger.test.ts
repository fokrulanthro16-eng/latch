import { describe, expect, it } from 'vitest';
import { call, governor } from './helpers';
import { verifyLedgerInvariants } from '../src/core/shadowLedger';

describe('shadow ledger and governor policy', () => {
  it('freezes a single transaction above the configured cap', () => {
    const latch = governor();
    const before = latch.getStateHash();
    const result = latch.evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: 500_001, currency: 'USD', memo: 'cap',
    }));
    expect(result.reasonCode).toBe('BLAST_RADIUS_EXCEEDED');
    expect(latch.getStateHash()).toBe(before);
  });

  it('enforces cumulative exposure across split transactions', () => {
    const latch = governor();
    const first = latch.evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: 500_000, currency: 'USD', memo: 'split one',
    }, { idempotencyKey: 'split-1' }));
    const second = latch.evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: 500_000, currency: 'USD', memo: 'split two',
    }, { idempotencyKey: 'split-2' }));
    const third = latch.evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: 1, currency: 'USD', memo: 'split three',
    }, { idempotencyKey: 'split-3' }));
    expect(first.verdict).toBe('ALLOW');
    expect(second.verdict).toBe('ALLOW');
    expect(third.reasonCode).toBe('BLAST_RADIUS_EXCEEDED');
  });

  it('computes a 25-row refund diff and freezes without live mutation', () => {
    const latch = governor();
    const before = latch.getStateHash();
    const result = latch.evaluate(call('bulk_refund', {
      customerIds: Array.from({ length: 25 }, (_, index) => `CUS-${index}`),
      amountCents: 3_600_000, currency: 'USD', memo: 'batch',
    }));
    expect(result.verdict).toBe('FREEZE');
    expect(result.blastRadius?.affectedRowCount).toBe(25);
    expect(result.blastRadius?.diff.filter((entry) => entry.entityType === 'JOURNAL')).toHaveLength(25);
    expect(latch.getStateHash()).toBe(before);
  });

  it('freezes bank changes by default', () => {
    const result = governor().evaluate(call('change_vendor_bank', {
      vendorId: 'VND-NORTHWIND', iban: 'NL91ABNA0417164300',
    }));
    expect(result.reasonCode).toBe('SENSITIVE_MUTATION_REQUIRES_APPROVAL');
  });

  it('posts balanced journal legs and reconciles every account', () => {
    const latch = governor();
    const result = latch.evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: 20_000, currency: 'USD', memo: 'balanced',
    }));
    expect(result.verdict).toBe('ALLOW');
    const state = latch.getState();
    expect(state.journal[0]?.legs[0]?.amountCents).toBe(state.journal[0]?.legs[1]?.amountCents);
    expect(verifyLedgerInvariants(state)).toBeUndefined();
    expect(latch.verifyInvariants()).toBe(true);
  });

  it('keeps state unchanged for block and freeze', () => {
    const latch = governor();
    const before = latch.getStateHash();
    const blocked = latch.evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: -1, currency: 'USD', memo: 'bad',
    }));
    const frozen = latch.evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: 500_001, currency: 'USD', memo: 'large',
    }, { idempotencyKey: 'large' }));
    expect(blocked.verdict).toBe('BLOCK');
    expect(frozen.verdict).toBe('FREEZE');
    expect(latch.getStateHash()).toBe(before);
  });

  it('appends a compensating reversal and rejects double rollback', () => {
    const latch = governor();
    const allowed = latch.evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: 20_000, currency: 'USD', memo: 'rollback',
    }));
    const token = allowed.rollbackToken;
    expect(token).toBeDefined();
    const first = latch.rollback(token?.tokenId as string, 'operator-01');
    expect(first.verdict).toBe('ALLOW');
    expect(latch.getState().journal.map((entry) => entry.type)).toEqual(['PAYOUT', 'COMPENSATING_REVERSAL']);
    expect(latch.getState().accounts[0]?.balanceCents).toBe(25_000_000);
    expect(latch.rollback(token?.tokenId as string, 'operator-01').reasonCode).toBe('ROLLBACK_ALREADY_EXECUTED');
  });
});