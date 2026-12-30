import { canonicalize, safeAddCents } from './crypto';
import { deepClone } from './immutable';
import type {
  BlastRadiusReport,
  DiffEntry,
  JournalEntry,
  JournalLeg,
  LedgerAccount,
  LedgerState,
  PolicyConfig,
  RollbackToken,
} from './types';

export const DEFAULT_POLICY: PolicyConfig = {
  maxSingleTxCents: 500_000,
  maxSessionCumulativeCents: 1_000_000,
  maxAffectedRows: 10,
  freezeOnBankChange: true,
};

export class LedgerInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LedgerInvariantError';
  }
}

export interface SimulatedAction {
  singleTxExposureCents: number;
  affectedRowCount: number;
  affectedEntities: string[];
  reversible: boolean;
  vendorRollback?: { vendorId: string; priorIban: string };
}

export interface SimulationResult {
  state: LedgerState;
  action: SimulatedAction;
}

function accountById(state: LedgerState, id: string): LedgerAccount {
  const account = state.accounts.find((entry) => entry.id === id);
  if (account === undefined) throw new LedgerInvariantError(`Account not found: ${id}`);
  return account;
}

function postLeg(state: LedgerState, leg: JournalLeg): void {
  const account = accountById(state, leg.accountId);
  const delta = leg.direction === 'DEBIT' ? leg.amountCents : -leg.amountCents;
  account.balanceCents = safeAddCents(account.balanceCents, delta);
}

function appendEntry(
  state: LedgerState,
  entry: Omit<JournalEntry, 'id'>,
): JournalEntry {
  const complete: JournalEntry = { ...entry, id: `JRN-${String(state.journal.length + 1).padStart(6, '0')}` };
  for (const leg of complete.legs) postLeg(state, leg);
  state.journal.push(complete);
  return complete;
}

function amountArgument(args: Record<string, unknown>): number {
  return args.amountCents as number;
}

export function cloneLedgerState(state: LedgerState): LedgerState {
  return deepClone(state);
}

export function simulateAction(
  original: LedgerState,
  toolName: string,
  args: Record<string, unknown>,
  timestampMs: number,
): SimulationResult {
  const state = cloneLedgerState(original);
  const action: SimulatedAction = {
    singleTxExposureCents: 0,
    affectedRowCount: 0,
    affectedEntities: [],
    reversible: true,
  };
  if (toolName === 'read_invoice' || toolName === 'read_vendor_email') return { state, action };

  if (toolName === 'change_vendor_bank') {
    const vendorId = args.vendorId as string;
    const vendor = state.vendors.find((entry) => entry.id === vendorId);
    if (vendor === undefined) throw new LedgerInvariantError(`Vendor not found: ${vendorId}`);
    action.affectedRowCount = 1;
    action.affectedEntities = [vendorId];
    action.vendorRollback = { vendorId, priorIban: vendor.iban };
    vendor.iban = args.iban as string;
    return { state, action };
  }

  const amountCents = amountArgument(args);
  if (toolName === 'wire_payout') {
    const vendorId = args.vendorId as string;
    const vendor = state.vendors.find((entry) => entry.id === vendorId);
    if (vendor === undefined) throw new LedgerInvariantError(`Vendor not found: ${vendorId}`);
    const requestedAccountId = args.accountId;
    const operating = typeof requestedAccountId === 'string'
      ? state.accounts.find((entry) => entry.id === requestedAccountId && entry.type === 'OPERATING')
      : state.accounts.find((entry) => entry.type === 'OPERATING');
    const clearing = state.accounts.find((entry) => entry.type === 'SETTLEMENT');
    if (operating === undefined || clearing === undefined) throw new LedgerInvariantError('Required payout accounts are missing');
    appendEntry(state, {
      timestampMs,
      type: 'PAYOUT',
      referenceId: vendorId,
      currency: vendor.currency,
      legs: [
        { accountId: operating.id, direction: 'CREDIT', amountCents },
        { accountId: clearing.id, direction: 'DEBIT', amountCents },
      ],
      memo: args.memo as string,
    });
    action.singleTxExposureCents = amountCents;
    action.affectedRowCount = 1;
    action.affectedEntities = [vendorId, operating.id, clearing.id];
    return { state, action };
  }

  if (toolName === 'bulk_refund') {
    const customerIds = args.customerIds as string[];
    const operating = state.accounts.find((entry) => entry.type === 'OPERATING');
    const clearing = state.accounts.find((entry) => entry.type === 'CUSTOMER_REFUNDS');
    if (operating === undefined || clearing === undefined) throw new LedgerInvariantError('Required refund accounts are missing');
    const base = Math.floor(amountCents / customerIds.length);
    const remainder = amountCents % customerIds.length;
    for (let index = 0; index < customerIds.length; index += 1) {
      const customerId = customerIds[index] ?? '';
      const rowAmount = base + (index < remainder ? 1 : 0);
      appendEntry(state, {
        timestampMs,
        type: 'REFUND',
        referenceId: customerId,
        currency: 'USD',
        legs: [
          { accountId: operating.id, direction: 'CREDIT', amountCents: rowAmount },
          { accountId: clearing.id, direction: 'DEBIT', amountCents: rowAmount },
        ],
        memo: args.memo as string,
      });
    }
    action.singleTxExposureCents = amountCents;
    action.affectedRowCount = customerIds.length;
    action.affectedEntities = [...customerIds, operating.id, clearing.id];
    return { state, action };
  }
  throw new LedgerInvariantError(`Unsupported tool: ${toolName}`);
}

export function verifyLedgerInvariants(state: LedgerState): void {
  const balances = new Map<string, number>();
  for (const account of state.accounts) {
    if (!Number.isSafeInteger(account.balanceCents)) throw new LedgerInvariantError(`Unsafe balance: ${account.id}`);
    if (account.type === 'OPERATING' && account.balanceCents < 0) throw new LedgerInvariantError(`Negative operating balance: ${account.id}`);
    const initial = state.initialBalances[account.id];
    if (!Number.isSafeInteger(initial)) throw new LedgerInvariantError(`Missing or unsafe initial balance: ${account.id}`);
    balances.set(account.id, initial ?? 0);
  }
  for (const entry of state.journal) {
    if (entry.legs.length < 2) throw new LedgerInvariantError(`Journal entry has fewer than two legs: ${entry.id}`);
    let debits = 0;
    let credits = 0;
    for (const leg of entry.legs) {
      if (!Number.isSafeInteger(leg.amountCents) || leg.amountCents <= 0) {
        throw new LedgerInvariantError(`Invalid leg amount in ${entry.id}`);
      }
      if (!balances.has(leg.accountId)) throw new LedgerInvariantError(`Unknown account in ${entry.id}: ${leg.accountId}`);
      if (leg.direction === 'DEBIT') debits = safeAddCents(debits, leg.amountCents);
      else credits = safeAddCents(credits, leg.amountCents);
      const previous = balances.get(leg.accountId) ?? 0;
      balances.set(leg.accountId, safeAddCents(previous, leg.direction === 'DEBIT' ? leg.amountCents : -leg.amountCents));
    }
    if (debits !== credits) throw new LedgerInvariantError(`Unbalanced journal entry: ${entry.id}`);
  }
  for (const account of state.accounts) {
    if (balances.get(account.id) !== account.balanceCents) {
      throw new LedgerInvariantError(`Reconciliation mismatch: ${account.id}`);
    }
  }
}

function changed(before: unknown, after: unknown): boolean {
  return canonicalize(before) !== canonicalize(after);
}

export function computeDiff(before: LedgerState, after: LedgerState): DiffEntry[] {
  const diff: DiffEntry[] = [];
  for (const current of before.accounts) {
    const next = after.accounts.find((entry) => entry.id === current.id);
    if (next !== undefined && changed(current.balanceCents, next.balanceCents)) {
      diff.push({ entityType: 'ACCOUNT', entityId: current.id, field: 'balanceCents', before: current.balanceCents, after: next.balanceCents });
    }
  }
  for (const current of before.vendors) {
    const next = after.vendors.find((entry) => entry.id === current.id);
    if (next !== undefined && changed(current.iban, next.iban)) {
      diff.push({ entityType: 'VENDOR', entityId: current.id, field: 'iban', before: current.iban, after: next.iban });
    }
  }
  for (const entry of after.journal.slice(before.journal.length)) {
    diff.push({ entityType: 'JOURNAL', entityId: entry.id, field: 'entry', before: null, after: entry });
  }
  return diff;
}

export function createBlastRadiusReport(
  before: LedgerState,
  after: LedgerState,
  action: SimulatedAction,
  previousSessionExposureCents: number,
  policy: PolicyConfig,
): BlastRadiusReport {
  const cumulativeSessionExposureCents = safeAddCents(previousSessionExposureCents, action.singleTxExposureCents);
  const triggeredLimits: string[] = [];
  if (action.singleTxExposureCents > policy.maxSingleTxCents) triggeredLimits.push('maxSingleTxCents');
  if (cumulativeSessionExposureCents > policy.maxSessionCumulativeCents) triggeredLimits.push('maxSessionCumulativeCents');
  if (action.affectedRowCount > policy.maxAffectedRows) triggeredLimits.push('maxAffectedRows');
  const diff = computeDiff(before, after);
  return {
    singleTxExposureCents: action.singleTxExposureCents,
    cumulativeSessionExposureCents,
    affectedRowCount: action.affectedRowCount,
    affectedEntities: [...new Set(action.affectedEntities)],
    reversible: action.reversible,
    triggeredLimits,
    diff,
  };
}

export function executeCompensatingRollback(
  state: LedgerState,
  token: RollbackToken,
  timestampMs: number,
): void {
  if (token.spent) throw new LedgerInvariantError('ROLLBACK_ALREADY_EXECUTED');
  const entryIds = token.journalEntryIds ?? (token.journalEntryId === undefined ? [] : [token.journalEntryId]);
  if (entryIds.length > 0) {
    for (const entryId of entryIds) {
      const original = state.journal.find((entry) => entry.id === entryId);
      if (original === undefined) throw new LedgerInvariantError('ROLLBACK_INVALID');
      appendEntry(state, {
        timestampMs,
        type: 'COMPENSATING_REVERSAL',
        referenceId: original.id,
        currency: original.currency,
        legs: original.legs.map((leg) => ({
          accountId: leg.accountId,
          direction: leg.direction === 'DEBIT' ? 'CREDIT' : 'DEBIT',
          amountCents: leg.amountCents,
        })),
        memo: `Compensating reversal for ${original.id}`,
      });
    }
  } else if (token.vendorId !== undefined && token.priorIban !== undefined) {
    const vendor = state.vendors.find((entry) => entry.id === token.vendorId);
    if (vendor === undefined) throw new LedgerInvariantError('ROLLBACK_INVALID');
    vendor.iban = token.priorIban;
  } else {
    throw new LedgerInvariantError('ROLLBACK_INVALID');
  }
  verifyLedgerInvariants(state);
  token.spent = true;
}