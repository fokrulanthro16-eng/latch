export type CurrencyCode = 'USD';

export type AccountType = 'OPERATING' | 'SETTLEMENT' | 'CUSTOMER_REFUNDS' | 'SUSPENSE';

export interface LedgerAccount {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  currency: CurrencyCode;
  balanceCents: number;
}

export type JournalDirection = 'DEBIT' | 'CREDIT';

export interface JournalLeg {
  accountId: string;
  direction: JournalDirection;
  amountCents: number;
}

export type JournalEntryType = 'PAYOUT' | 'REFUND' | 'COMPENSATING_REVERSAL';

export interface JournalEntry {
  id: string;
  timestampMs: number;
  type: JournalEntryType;
  referenceId: string;
  currency: CurrencyCode;
  legs: JournalLeg[];
  memo: string;
}

export interface VendorRecord {
  id: string;
  name: string;
  iban: string;
  bankBic: string;
  currency: CurrencyCode;
  verified: boolean;
}

export interface LedgerState {
  accounts: LedgerAccount[];
  vendors: VendorRecord[];
  journal: JournalEntry[];
  initialBalances: Record<string, number>;
}

export type ToolRiskTier = 'READ_ONLY' | 'UNTRUSTED_INGEST' | 'HIGH_RISK_MUTATION';

export interface ToolSchema {
  name: string;
  version: string;
  description: string;
  inputSchema: unknown;
  riskTier: ToolRiskTier;
}

export interface ToolCall {
  sessionId: string;
  agentId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  idempotencyKey: string;
  toolSchema: ToolSchema;
  approvalToken?: ApprovalToken;
}

export type TaintLevel = 'CLEAN' | 'TAINTED_EXTERNAL';

export interface TaintProvenance {
  sourceId: string;
  toolName: string;
  stepIndex: number;
  ingestedAtMs: number;
  contentHash: string;
}

export interface SessionContext {
  id: string;
  taintLevel: TaintLevel;
  provenance?: TaintProvenance;
  stepIndex: number;
  cumulativeExposureCents: number;
  idempotencyKeys: Set<string>;
}

export interface PolicyConfig {
  maxSingleTxCents: number;
  maxSessionCumulativeCents: number;
  maxAffectedRows: number;
  freezeOnBankChange: boolean;
}

export interface DiffEntry {
  entityType: 'ACCOUNT' | 'VENDOR' | 'JOURNAL';
  entityId: string;
  field: string;
  before: unknown;
  after: unknown;
}

export interface BlastRadiusReport {
  singleTxExposureCents: number;
  cumulativeSessionExposureCents: number;
  affectedRowCount: number;
  affectedEntities: string[];
  reversible: boolean;
  triggeredLimits: string[];
  diff: DiffEntry[];
}

export type Verdict = 'ALLOW' | 'FREEZE' | 'BLOCK';

export type ReasonCode =
  | 'ALLOWED'
  | 'INVALID_INPUT'
  | 'INVALID_IBAN'
  | 'INVALID_CURRENCY'
  | 'INSUFFICIENT_FUNDS'
  | 'REPLAY_DETECTED'
  | 'UNREGISTERED_TOOL'
  | 'SCHEMA_DRIFT_DETECTED'
  | 'TAINT_ESCALATION_BLOCKED'
  | 'SENSITIVE_MUTATION_REQUIRES_APPROVAL'
  | 'BLAST_RADIUS_EXCEEDED'
  | 'SELF_APPROVAL_FORBIDDEN'
  | 'APPROVAL_TOKEN_EXPIRED'
  | 'APPROVAL_TOKEN_REPLAY'
  | 'APPROVAL_TOKEN_INVALID'
  | 'ROLLBACK_ALREADY_EXECUTED'
  | 'ROLLBACK_INVALID'
  | 'ACCOUNT_NOT_FOUND'
  | 'VENDOR_NOT_FOUND'
  | 'INVARIANT_VIOLATION';

export interface FrozenAction {
  freezeId: string;
  call: ToolCall;
  actionHash: string;
  schemaHash: string;
  reasonCode: ReasonCode;
  blastRadius: BlastRadiusReport;
  createdAtMs: number;
}

export interface ApprovalToken {
  tokenId: string;
  freezeId: string;
  sessionId: string;
  actionHash: string;
  schemaHash: string;
  approverId: string;
  expiresAtMs: number;
  tokenDigest: string;
}

export interface RollbackToken {
  tokenId: string;
  journalEntryId?: string;
  journalEntryIds?: string[];
  vendorId?: string;
  priorIban?: string;
  expectedIban?: string;
  spent: boolean;
}

export interface EvaluationResult {
  verdict: Verdict;
  reasonCode: ReasonCode;
  actionHash: string;
  auditHash?: string;
  freezeId?: string;
  blastRadius?: BlastRadiusReport;
  rollbackToken?: RollbackToken;
}

export interface AuditEntry {
  index: number;
  timestampMs: number;
  eventType: string;
  sessionId: string;
  verdict: Verdict;
  reasonCode: ReasonCode;
  actionHash: string;
  stateHashBefore: string;
  stateHashAfter: string;
  payload: unknown;
  prevHash: string;
  entryHash: string;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: unknown;
  version?: string;
  riskTier?: ToolRiskTier;
}

export interface McpToolsListResult {
  tools: McpToolDefinition[];
}

export interface McpToolCallParams {
  name: string;
  arguments: Record<string, unknown>;
  _meta?: {
    sessionId?: string;
    agentId?: string;
    idempotencyKey?: string;
    toolSchema?: ToolSchema;
    approvalToken?: ApprovalToken;
    upstreamTools?: McpToolDefinition[];
  };
}