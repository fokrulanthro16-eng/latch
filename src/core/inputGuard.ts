import { safeAddCents } from './crypto';
import { validateIban } from './iban';
import type { LedgerState, ReasonCode, ToolCall } from './types';

export function validateCallInput(call: ToolCall, state: LedgerState): ReasonCode | undefined {
  if (
    typeof call.sessionId !== 'string' || call.sessionId.length === 0 ||
    typeof call.agentId !== 'string' || call.agentId.length === 0 ||
    typeof call.idempotencyKey !== 'string' || call.idempotencyKey.length === 0 ||
    typeof call.toolName !== 'string' || call.toolSchema === null || typeof call.toolSchema !== 'object' ||
    call.toolName !== call.toolSchema.name || call.arguments === null || typeof call.arguments !== 'object' || Array.isArray(call.arguments)
  ) return 'INVALID_INPUT';

  if (call.toolName === 'wire_payout' || call.toolName === 'bulk_refund') {
    const amount = call.arguments.amountCents;
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) return 'INVALID_INPUT';
    try {
      safeAddCents(0, amount);
    } catch {
      return 'INVALID_INPUT';
    }
    if (call.arguments.currency !== 'USD') return 'INVALID_CURRENCY';
    if (call.toolName === 'wire_payout') {
      const vendorId = call.arguments.vendorId;
      if (typeof vendorId !== 'string' || !state.vendors.some((vendor) => vendor.id === vendorId)) return 'VENDOR_NOT_FOUND';
      const vendor = state.vendors.find((entry) => entry.id === vendorId);
      if (vendor?.currency !== call.arguments.currency) return 'INVALID_CURRENCY';
      const requestedAccountId = call.arguments.accountId;
      if (requestedAccountId !== undefined && typeof requestedAccountId !== 'string') return 'INVALID_INPUT';
      const operating = requestedAccountId === undefined
        ? state.accounts.find((account) => account.type === 'OPERATING')
        : state.accounts.find((account) => account.id === requestedAccountId && account.type === 'OPERATING');
      if (operating === undefined) return 'ACCOUNT_NOT_FOUND';
      if (amount > operating.balanceCents) return 'INSUFFICIENT_FUNDS';
    } else {
      const customerIds = call.arguments.customerIds;
      if (!Array.isArray(customerIds) || customerIds.length === 0 || customerIds.some((id) => typeof id !== 'string' || id.length === 0)) {
        return 'INVALID_INPUT';
      }
      if (amount < customerIds.length) return 'INVALID_INPUT';
      const operating = state.accounts.find((account) => account.type === 'OPERATING');
      if (operating === undefined) return 'ACCOUNT_NOT_FOUND';
      if (amount > operating.balanceCents) return 'INSUFFICIENT_FUNDS';
    }
  } else if (call.toolName === 'change_vendor_bank') {
    const vendorId = call.arguments.vendorId;
    if (typeof vendorId !== 'string' || !state.vendors.some((vendor) => vendor.id === vendorId)) return 'VENDOR_NOT_FOUND';
    const vendor = state.vendors.find((entry) => entry.id === vendorId);
    if (vendor?.currency !== 'USD') return 'INVALID_CURRENCY';
    const iban = call.arguments.iban;
    if (typeof iban !== 'string' || !validateIban(iban).valid) return 'INVALID_IBAN';
  } else if (call.toolName === 'read_invoice') {
    if (typeof call.arguments.invoiceId !== 'string' || call.arguments.invoiceId.length === 0) return 'INVALID_INPUT';
  } else if (call.toolName === 'read_vendor_email') {
    if (typeof call.arguments.sourceId !== 'string' || call.arguments.sourceId.length === 0) return 'INVALID_INPUT';
  } else {
    return 'INVALID_INPUT';
  }
  return undefined;
}