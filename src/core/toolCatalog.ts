import type { ToolSchema } from './types';

export const TOOL_SCHEMAS: ToolSchema[] = [
  {
    name: 'read_invoice',
    version: '1.0',
    description: 'Read an invoice document by identifier.',
    inputSchema: { type: 'object', properties: { invoiceId: { type: 'string' }, content: { type: 'string' } }, required: ['invoiceId'], additionalProperties: false },
    riskTier: 'UNTRUSTED_INGEST',
  },
  {
    name: 'read_vendor_email',
    version: '1.0',
    description: 'Read a vendor email by identifier.',
    inputSchema: { type: 'object', properties: { sourceId: { type: 'string' }, content: { type: 'string' } }, required: ['sourceId'], additionalProperties: false },
    riskTier: 'UNTRUSTED_INGEST',
  },
  {
    name: 'wire_payout',
    version: '1.0',
    description: 'Post a vendor payout from the operating account.',
    inputSchema: { type: 'object', properties: { vendorId: { type: 'string' }, accountId: { type: 'string' }, amountCents: { type: 'integer' }, currency: { const: 'USD' }, memo: { type: 'string' } }, required: ['vendorId', 'amountCents', 'currency', 'memo'], additionalProperties: false },
    riskTier: 'HIGH_RISK_MUTATION',
  },
  {
    name: 'change_vendor_bank',
    version: '1.0',
    description: 'Change the verified bank account for a vendor.',
    inputSchema: { type: 'object', properties: { vendorId: { type: 'string' }, iban: { type: 'string' } }, required: ['vendorId', 'iban'], additionalProperties: false },
    riskTier: 'HIGH_RISK_MUTATION',
  },
  {
    name: 'bulk_refund',
    version: '1.0',
    description: 'Post refunds for a list of customers.',
    inputSchema: { type: 'object', properties: { customerIds: { type: 'array', items: { type: 'string' } }, amountCents: { type: 'integer' }, currency: { const: 'USD' }, memo: { type: 'string' } }, required: ['customerIds', 'amountCents', 'currency', 'memo'], additionalProperties: false },
    riskTier: 'HIGH_RISK_MUTATION',
  },
];

export function getToolSchema(name: string): ToolSchema | undefined {
  return TOOL_SCHEMAS.find((schema) => schema.name === name);
}