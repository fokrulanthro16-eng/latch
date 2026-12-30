import { describe, expect, it } from 'vitest';
import { createSeededGovernor } from '../src/core/scenarios';
import { call, schema } from './helpers';

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

describe('seeded invariant fuzz', () => {
  it('preserves ledger, taint, and chain invariants for 500 randomized operations', () => {
    const random = mulberry32(0x1a7c2026);
    const latch = createSeededGovernor();
    const taintedSessions = new Set<string>();
    const validIbans = ['DE89370400440532013000', 'GB29NWBK60161331926819', 'NL91ABNA0417164300'];

    for (let index = 0; index < 500; index += 1) {
      const sessionId = `fuzz-session-${index}`;
      const kind = Math.floor(random() * 8);
      if (kind === 0) {
        latch.evaluate(call('wire_payout', {
          vendorId: 'VND-NORTHWIND', amountCents: 1_000 + Math.floor(random() * 4_000), currency: 'USD', memo: 'fuzz payout',
        }, { sessionId, idempotencyKey: `fuzz-payout-${index}` }));
      } else if (kind === 1) {
        latch.evaluate(call('read_invoice', { invoiceId: `INV-${index}`, content: `external-${Math.floor(random() * 10_000)}` }, {
          sessionId, idempotencyKey: `fuzz-ingest-${index}`,
        }));
        latch.evaluate(call('wire_payout', {
          vendorId: 'VND-NORTHWIND', amountCents: 1_000, currency: 'USD', memo: 'tainted attempt',
        }, { sessionId, idempotencyKey: `fuzz-tainted-${index}` }));
        taintedSessions.add(sessionId);
      } else if (kind === 2) {
        const payout = latch.evaluate(call('wire_payout', {
          vendorId: 'VND-HELIOS-CLOUD', amountCents: 2_000, currency: 'USD', memo: 'rollback fuzz',
        }, { sessionId, idempotencyKey: `fuzz-rollback-${index}` }));
        if (payout.rollbackToken !== undefined) latch.rollback(payout.rollbackToken.tokenId, 'fuzz-operator');
      } else if (kind === 3) {
        const repeated = call('read_invoice', { invoiceId: `INV-REPLAY-${index}` }, {
          sessionId, idempotencyKey: `fuzz-replay-${index}`,
        });
        latch.evaluate(repeated);
        expect(latch.evaluate(repeated).reasonCode).toBe('REPLAY_DETECTED');
      } else if (kind === 4) {
        const pinned = schema('wire_payout');
        latch.evaluate(call('wire_payout', {
          vendorId: 'VND-NORTHWIND', amountCents: 2_000, currency: 'USD', memo: 'schema drift',
        }, {
          sessionId,
          idempotencyKey: `fuzz-schema-${index}`,
          toolSchema: { ...pinned, description: `${pinned.description} ${index}` },
        }));
      } else if (kind === 5) {
        latch.evaluate(call('change_vendor_bank', {
          vendorId: 'VND-NORTHWIND', iban: `DE8937040044053201300${index % 10}`,
        }, { sessionId, idempotencyKey: `fuzz-iban-${index}` }));
      } else if (kind === 6) {
        const change = latch.evaluate(call('change_vendor_bank', {
          vendorId: 'VND-HELIOS-CLOUD', iban: validIbans[Math.floor(random() * validIbans.length)] ?? validIbans[0] as string,
        }, { sessionId, idempotencyKey: `fuzz-approval-${index}` }));
        if (change.freezeId !== undefined) {
          const approval = latch.approveFrozen(change.freezeId, `operator-${index}`);
          latch.executeApproved(change.freezeId, approval);
        }
      } else {
        latch.evaluate(call('bulk_refund', {
          customerIds: [`CUS-${index}-A`, `CUS-${index}-B`],
          amountCents: 40_000 + Math.floor(random() * 10_000), currency: 'USD', memo: 'fuzz refund',
        }, { sessionId, idempotencyKey: `fuzz-refund-${index}` }));
      }

      expect(latch.verifyInvariants()).toBe(true);
      expect(latch.verifyAuditLog().valid).toBe(true);
      for (const taintedSession of taintedSessions) {
        expect(latch.getSession(taintedSession)?.taintLevel).toBe('TAINTED_EXTERNAL');
      }
    }
  }, 120_000);
});