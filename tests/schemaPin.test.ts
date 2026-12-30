import { describe, expect, it } from 'vitest';
import { SchemaPinRegistry } from '../src/core/schemaPin';
import { schema } from './helpers';

describe('SchemaPinRegistry', () => {
  it('accepts an exact pinned schema', () => {
    const pinned = schema('wire_payout');
    expect(new SchemaPinRegistry([pinned]).verifySchema(pinned).valid).toBe(true);
  });

  it('treats reordered JSON schema keys as equivalent', () => {
    const pinned = schema('wire_payout');
    const reordered = {
      ...pinned,
      inputSchema: {
        required: ['vendorId', 'amountCents', 'currency', 'memo'],
        additionalProperties: false,
        properties: {
          memo: { type: 'string' }, currency: { const: 'USD' },
          amountCents: { type: 'integer' }, accountId: { type: 'string' }, vendorId: { type: 'string' },
        },
        type: 'object',
      },
    };
    expect(new SchemaPinRegistry([pinned]).verifySchema(reordered).valid).toBe(true);
  });

  it('detects description drift', () => {
    const pinned = schema('wire_payout');
    const result = new SchemaPinRegistry([pinned]).verifySchema({ ...pinned, description: `${pinned.description}.` });
    expect(result.reasonCode).toBe('SCHEMA_DRIFT_DETECTED');
    expect(result.expectedHash).not.toBe(result.observedHash);
  });

  it('detects hidden parameter injection', () => {
    const pinned = schema('wire_payout');
    const changed = { ...pinned, inputSchema: { ...pinned.inputSchema as object, properties: { injected: { type: 'string' } } } };
    expect(new SchemaPinRegistry([pinned]).verifySchema(changed).reasonCode).toBe('SCHEMA_DRIFT_DETECTED');
  });

  it('detects risk-tier downgrade and unregistered tools', () => {
    const pinned = schema('wire_payout');
    expect(new SchemaPinRegistry([pinned]).verifySchema({ ...pinned, riskTier: 'READ_ONLY' }).reasonCode).toBe('SCHEMA_DRIFT_DETECTED');
    expect(new SchemaPinRegistry([pinned]).verifySchema({ ...pinned, name: 'other_tool' }).reasonCode).toBe('UNREGISTERED_TOOL');
  });
});