import { describe, expect, it } from 'vitest';
import { validateIban } from '../src/core/iban';

describe('validateIban', () => {
  it.each([
    'DE89370400440532013000',
    'GB29NWBK60161331926819',
    'FR7630006000011234567890189',
    'NL91ABNA0417164300',
  ])('accepts valid checksum %s', (iban) => {
    expect(validateIban(iban)).toEqual({ valid: true, normalized: iban });
  });

  it('normalizes ASCII spaces', () => {
    expect(validateIban('DE89 3704 0044 0532 0130 00')).toEqual({ valid: true, normalized: 'DE89370400440532013000' });
  });

  it('rejects a corrupted checksum', () => {
    expect(validateIban('DE88370400440532013000').valid).toBe(false);
  });

  it('rejects invalid length and characters', () => {
    expect(validateIban('DE893704004405').valid).toBe(false);
    expect(validateIban('DE89-370400440532013000').valid).toBe(false);
  });

  it('rejects lowercase and non-space whitespace', () => {
    expect(validateIban('de89370400440532013000').valid).toBe(false);
    expect(validateIban('DE89\t370400440532013000').valid).toBe(false);
  });
});