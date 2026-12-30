import { describe, expect, it } from 'vitest';
import { call, governor } from './helpers';

describe('input rejection paths', () => {
  it.each([-1, 0, 10.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER])('rejects invalid or unavailable cents %s', (amountCents) => {
    const result = governor().evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents, currency: 'USD', memo: 'bad amount',
    }));
    expect(result.verdict).toBe('BLOCK');
  });

  it('rejects invalid IBAN', () => {
    const result = governor().evaluate(call('change_vendor_bank', { vendorId: 'VND-NORTHWIND', iban: 'DE89370400440532013001' }));
    expect(result.reasonCode).toBe('INVALID_IBAN');
  });

  it('rejects wrong currency', () => {
    const result = governor().evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: 100, currency: 'EUR', memo: 'wrong currency',
    }));
    expect(result.reasonCode).toBe('INVALID_CURRENCY');
  });

  it('blocks duplicate idempotency keys', () => {
    const latch = governor();
    const original = call('read_invoice', { invoiceId: 'INV-1' });
    expect(latch.evaluate(original).verdict).toBe('ALLOW');
    expect(latch.evaluate(original).reasonCode).toBe('REPLAY_DETECTED');
  });

  it('rejects insufficient funds', () => {
    const result = governor().evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', amountCents: 25_000_001, currency: 'USD', memo: 'too large for account',
    }));
    expect(result.reasonCode).toBe('INSUFFICIENT_FUNDS');
  });

  it('rejects unknown vendors', () => {
    const result = governor().evaluate(call('wire_payout', {
      vendorId: 'VND-MISSING', amountCents: 100, currency: 'USD', memo: 'unknown',
    }));
    expect(result.reasonCode).toBe('VENDOR_NOT_FOUND');
  });

  it('rejects unknown payout accounts', () => {
    const result = governor().evaluate(call('wire_payout', {
      vendorId: 'VND-NORTHWIND', accountId: '9999-MISSING', amountCents: 100, currency: 'USD', memo: 'unknown account',
    }));
    expect(result.reasonCode).toBe('ACCOUNT_NOT_FOUND');
  });

  it('rejects an empty bulk refund', () => {
    const result = governor().evaluate(call('bulk_refund', {
      customerIds: [], amountCents: 100, currency: 'USD', memo: 'empty',
    }));
    expect(result.reasonCode).toBe('INVALID_INPUT');
  });
});