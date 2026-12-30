import { canonicalize, sha256 } from './crypto';
import type { AuditEntry } from './types';

export const AUDIT_GENESIS_HASH = '0'.repeat(64);

type AuditEntryInput = Omit<AuditEntry, 'index' | 'prevHash' | 'entryHash'>;

function hashEntry(entry: Omit<AuditEntry, 'entryHash'>): string {
  return sha256(canonicalize(entry));
}

export function appendAuditEntry(entries: AuditEntry[], input: AuditEntryInput): AuditEntry {
  const previous = entries[entries.length - 1];
  const unhashed: Omit<AuditEntry, 'entryHash'> = {
    ...input,
    index: entries.length,
    prevHash: previous?.entryHash ?? AUDIT_GENESIS_HASH,
  };
  const entry: AuditEntry = { ...unhashed, entryHash: hashEntry(unhashed) };
  entries.push(entry);
  return entry;
}

export function serializeNdjson(entries: AuditEntry[]): string {
  return entries.map((entry) => canonicalize(entry)).join('\n') + (entries.length > 0 ? '\n' : '');
}

export function parseNdjson(raw: string): AuditEntry[] {
  if (raw.trim() === '') return [];
  return raw.split(/\r?\n/).filter((line) => line.length > 0).map((line, position) => {
    let value: unknown;
    try {
      value = JSON.parse(line) as unknown;
    } catch {
      throw new Error(`Invalid NDJSON at line ${position + 1}`);
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`Invalid audit entry at line ${position + 1}`);
    }
    return value as AuditEntry;
  });
}

export interface ChainVerification {
  valid: boolean;
  checkedCount: number;
  rootHash: string;
  brokenAtIndex?: number;
  reason?: string;
}

export function verifyChain(entries: AuditEntry[]): ChainVerification {
  let previousHash = AUDIT_GENESIS_HASH;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (entry === undefined) {
      return { valid: false, checkedCount: index, rootHash: previousHash, brokenAtIndex: index, reason: 'Missing entry' };
    }
    if (entry.index !== index) {
      return { valid: false, checkedCount: index, rootHash: previousHash, brokenAtIndex: index, reason: 'Non-contiguous index' };
    }
    if (entry.prevHash !== previousHash) {
      return { valid: false, checkedCount: index, rootHash: previousHash, brokenAtIndex: index, reason: 'Previous hash mismatch' };
    }
    const { entryHash, ...unhashed } = entry;
    if (hashEntry(unhashed) !== entryHash) {
      return { valid: false, checkedCount: index, rootHash: previousHash, brokenAtIndex: index, reason: 'Entry hash mismatch' };
    }
    previousHash = entryHash;
  }
  return { valid: true, checkedCount: entries.length, rootHash: previousHash };
}