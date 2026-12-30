import type {
  ApprovalToken,
  AuditEntry,
  BlastRadiusReport,
  LedgerState,
  PolicyConfig,
  ReasonCode,
  RollbackToken,
  TaintLevel,
  TaintProvenance,
  ToolCall,
  Verdict,
} from '../../core/types';

export type WorkbenchTab = 'cockpit' | 'audit' | 'playground' | 'registry';

export type ScenarioId = 'INVOICE_TAINT_WIRE' | 'RUNAWAY_BULK_REFUND' | 'MCP_SCHEMA_RUG_PULL';

export type GateStageStatus = 'PASS' | 'FREEZE' | 'BLOCK' | 'HALTED' | 'SKIPPED';

export interface GateStageDetail {
  label: string;
  value: string;
  tone?: 'neutral' | 'emerald' | 'amber' | 'crimson';
}

export interface GateStage {
  id: string;
  title: string;
  status: GateStageStatus;
  summary: string;
  details: GateStageDetail[];
}

export interface DriftedField {
  field: string;
  expected: string;
  observed: string;
}

export type TraceStepKind =
  | 'MCP_CALL'
  | 'MCP_LIST'
  | 'ROLLBACK'
  | 'APPROVAL_EXEC'
  | 'ADVERSARIAL_PROOF';

export interface TraceStep {
  stepId: string;
  sequence: number;
  kind: TraceStepKind;
  label: string;
  toolName: string;
  targetSummary: string;
  sessionId: string;
  agentId: string;
  idempotencyKey?: string;
  verdict: Verdict;
  reasonCode: ReasonCode | 'RPC_ERROR';
  actionHash?: string;
  auditHash?: string;
  freezeId?: string;
  frozenCall?: ToolCall;
  rollbackToken?: RollbackToken;
  blastRadius?: BlastRadiusReport;
  latencyMs: number;
  stateHashBefore: string;
  stateHashAfter: string;
  taintLevelAfter: TaintLevel;
  taintAfter?: TaintProvenance;
  latchedTaintHere: boolean;
  stages: GateStage[];
  rawRequest: unknown;
  rawResponse: unknown;
  expectedHash?: string;
  observedHash?: string;
  driftedFields?: DriftedField[];
}

export interface QueuedScenarioStep {
  key: string;
  label: string;
  toolName: string;
  summary: string;
  kind: 'MCP_CALL' | 'MCP_LIST' | 'ROLLBACK';
  request?: Record<string, unknown>;
}

export interface ScenarioDefinition {
  id: ScenarioId;
  code: string;
  title: string;
  subtitle: string;
  defaultSessionId: string;
  steps: QueuedScenarioStep[];
}

export interface CustomToolCallInput {
  toolName: 'read_invoice' | 'read_vendor_email' | 'wire_payout' | 'change_vendor_bank' | 'bulk_refund';
  sessionId: string;
  agentId: string;
  idempotencyKey: string;
  simulateSchemaDrift: boolean;
  invoiceId: string;
  sourceId: string;
  content: string;
  vendorId: string;
  amountCentsRaw: string;
  currency: string;
  memo: string;
  iban: string;
  customerIdsRaw: string;
}

export interface EvaluatedAuditRow {
  entry: AuditEntry;
  recomputedEntryHash: string;
  expectedPrevHash: string;
  indexValid: boolean;
  prevHashValid: boolean;
  entryHashValid: boolean;
  rowValid: boolean;
  reason?: string;
}

export interface EvidenceBundle {
  exportedAtIso: string;
  rootHash: string;
  policy: PolicyConfig;
  pinnedSchemas: Record<string, string>;
  ledgerState: LedgerState;
  invariantsVerified: boolean;
  auditCount: number;
  auditChainValid: boolean;
  auditNdjson: string;
}

export interface PlaygroundPreset {
  id: string;
  title: string;
  subtitle: string;
  payload: Record<string, unknown>;
}

export interface ExecutedFreezeRecord {
  freezeId: string;
  approvalToken: ApprovalToken;
}
