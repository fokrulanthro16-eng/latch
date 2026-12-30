import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalize, CanonicalizationError, safeAddCents, SafeIntegerError, sha256 } from '../src/core/crypto';

describe('sha256', () => {
  it('matches the empty-string vector', () => {
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('matches the abc vector', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it.each([55, 56, 64, 120, 128])('matches a %i-byte boundary vector', (length) => {
    const value = 'a'.repeat(length);
    expect(sha256(value)).toBe(createHash('sha256').update(value, 'utf8').digest('hex'));
  });

  it('encodes multi-byte UTF-8 before hashing', () => {
    expect(sha256('Latch € 東京 🧾')).toBe(createHash('sha256').update('Latch € 東京 🧾', 'utf8').digest('hex'));
  });

  it.each(Array.from({ length: 50 }, (_, index) => index))('matches Node SHA-256 for varied input %i', (index) => {
    const value = `${index}|${'x'.repeat(index * 3)}|${index % 2 === 0 ? 'café' : '東京'}`;
    expect(sha256(value)).toBe(createHash('sha256').update(value, 'utf8').digest('hex'));
  });
});

describe('canonicalize', () => {
  it('sorts keys recursively and omits undefined object properties', () => {
    expect(canonicalize({ z: 1, nested: { b: 2, a: 1 }, a: undefined })).toBe('{"nested":{"a":1,"b":2},"z":1}');
  });

  it('uses null for undefined array slots', () => {
    expect(canonicalize([undefined, 1])).toBe('[null,1]');
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])('rejects non-finite value %s', (value) => {
    expect(() => canonicalize(value)).toThrow(CanonicalizationError);
  });

  it('rejects functions, symbols, bigint, and root undefined', () => {
    expect(() => canonicalize(() => 1)).toThrow(CanonicalizationError);
    expect(() => canonicalize(Symbol('x'))).toThrow(CanonicalizationError);
    expect(() => canonicalize(1n)).toThrow(CanonicalizationError);
    expect(() => canonicalize(undefined)).toThrow(CanonicalizationError);
  });

  it('rejects circular references', () => {
    const value: { self?: unknown } = {};
    value.self = value;
    expect(() => canonicalize(value)).toThrow(CanonicalizationError);
  });
});

describe('safeAddCents', () => {
  it('adds safe integer minor units', () => {
    expect(safeAddCents(250, 75)).toBe(325);
  });

  it('rejects non-safe operands and overflow', () => {
    expect(() => safeAddCents(10.5, 1)).toThrow(SafeIntegerError);
    expect(() => safeAddCents(Number.MAX_SAFE_INTEGER, 1)).toThrow(SafeIntegerError);
  });
});