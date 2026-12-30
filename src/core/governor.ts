import { appendAuditEntry, serializeNdjson, verifyChain } from './auditChain';
import { canonicalize, sha256, safeAddCents } from './crypto';
import { validateCallInput } from './inputGuard';
import { deepClone, deepFreeze } from './immutable';
import { hashToolSchema, SchemaPinRegistry } from './schemaPin';
import {
  createBlastRadiusReport,
  DEFAULT_POLICY,
  executeCompensatingRollback,
  LedgerInvariantError,
  simulateAction,
  verifyLedgerInvariants,
} from './shadowLedger';
import { createApprovalToken, createSession, latchTaint, validateApprovalToken } from './taint';
import { TOOL_SCHEMAS } from './toolCatalog';
import type {
  ApprovalToken,
  AuditEntry,
  BlastRadiusReport,
  EvaluationResult,
  FrozenAction,
  LedgerState,
  PolicyConfig,
  ReasonCode,
  RollbackToken,
  SessionContext,
  ToolCall,
  ToolSchema,
} from './types';

export interface GovernorOptions {
  initialState: LedgerState;
  policy?: PolicyConfig;
  schemas?: ToolSchema[];
  clock?: () => number;
  idGenerator?: (prefix: string) => string;
}

interface IssuedApproval {
  token: ApprovalToken;
  used: boolean;
}

export class LatchGovernor {
  private state: LedgerState;
  private readonly policy: PolicyConfig;
  private readonly schemaRegistry: SchemaPinRegistry;
  private readonly clock: () => number;
  private readonly idGenerator: (prefix: string) => string;
  private idSequence = 0;
  private readonly sessions = new Map<string, SessionContext>();
  private readonly frozenActions = new Map<string, FrozenAction>();
  private readonly approvals = new Map<string, IssuedApproval>();
  private readonly rollbackTokens = new Map<string, RollbackToken>();
  private readonly auditEntries: AuditEntry[] = [];

  constructor(options: GovernorOptions) {
    this.state = deepClone(options.initialState);
    this.policy = { ...DEFAULT_POLICY, ...options.policy };
    this.schemaRegistry = new SchemaPinRegistry(options.schemas ?? TOOL_SCHEMAS);
    this.clock = options.clock ?? (() => Date.now());
    this.idGenerator = options.idGenerator ?? ((prefix) => `${prefix}-${String(++this.idSequence).padStart(6, '0')}`);
    verifyLedgerInvariants(this.state);
  }

  evaluate(call: ToolCall): EvaluationResult {
    const stateHashBefore = this.getStateHash();
    let actionHash = sha256('invalid-action');
    try {
      actionHash = sha256(canonicalize({
        sessionId: call.sessionId,
        agentId: call.agentId,
        toolName: call.toolName,
        arguments: call.arguments,
        idempotencyKey: call.idempotencyKey,
      }));
    } catch {
      return this.finishRejected(call, actionHash, stateHashBefore, 'BLOCK', 'INVALID_INPUT');
    }
    const inputReason = validateCallInput(call, this.state);
    if (inputReason !== undefined) return this.finishRejected(call, actionHash, stateHashBefore, 'BLOCK', inputReason);
    const session = this.getOrCreateSession(call.sessionId);
    session.stepIndex += 1;
    if (call.approvalToken === undefined && session.idempotencyKeys.has(call.idempotencyKey)) {
      return this.finishRejected(call, actionHash, stateHashBefore, 'BLOCK', 'REPLAY_DETECTED');
    }

    const schemaResult = this.schemaRegistry.verifySchema(call.toolSchema);
    if (!schemaResult.valid) {
      return this.finishRejected(call, actionHash, stateHashBefore, 'BLOCK', schemaResult.reasonCode ?? 'SCHEMA_DRIFT_DETECTED', {
        expectedHash: schemaResult.expectedHash,
        observedHash: schemaResult.observedHash,
      });
    }

    const schemaHash = schemaResult.observedHash;
    let simulation;
    try {
      simulation = simulateAction(this.state, call.toolName, call.arguments, this.clock());
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const reason: ReasonCode = message.startsWith('Vendor not found') ? 'VENDOR_NOT_FOUND' :
        message.startsWith('Account not found') || message.includes('accounts are missing') ? 'ACCOUNT_NOT_FOUND' : 'INVALID_INPUT';
      return this.finishRejected(call, actionHash, stateHashBefore, 'BLOCK', reason);
    }
    let blastRadius: BlastRadiusReport;
    try {
      blastRadius = createBlastRadiusReport(
        this.state,
        simulation.state,
        simulation.action,
        session.cumulativeExposureCents,
        this.policy,
      );
    } catch {
      return this.finishRejected(call, actionHash, stateHashBefore, 'BLOCK', 'INVALID_INPUT');
    }

    let approvalFailure: ReasonCode | undefined;
    if (call.approvalToken !== undefined) {
      const issued = this.approvals.get(call.approvalToken.tokenId);
      if (issued === undefined) {
        approvalFailure = 'APPROVAL_TOKEN_INVALID';
      } else {
        try {
          if (canonicalize(issued.token) !== canonicalize(call.approvalToken)) {
            approvalFailure = 'APPROVAL_TOKEN_INVALID';
          } else {
            approvalFailure = validateApprovalToken(call.approvalToken, {
              freezeId: call.approvalToken.freezeId,
              sessionId: call.sessionId,
              actionHash,
              schemaHash,
              agentId: call.agentId,
              now: this.clock(),
            }, new Set(issued.used ? [issued.token.tokenId] : []));
            if (approvalFailure === undefined && !this.frozenActions.has(call.approvalToken.freezeId)) {
              approvalFailure = 'APPROVAL_TOKEN_INVALID';
            }
          }
        } catch {
          approvalFailure = 'APPROVAL_TOKEN_INVALID';
        }
      }
      if (approvalFailure !== undefined) {
        return this.finishRejected(call, actionHash, stateHashBefore, 'BLOCK', approvalFailure, { freezeId: call.approvalToken.freezeId });
      }
    }

    const freezeReason = this.freezeReason(call, session, blastRadius);
    if (freezeReason !== undefined && call.approvalToken === undefined) {
      const freezeId = this.idGenerator('freeze');
      const frozen: FrozenAction = deepFreeze({
        freezeId,
        call: deepClone(call),
        actionHash,
        schemaHash,
        reasonCode: freezeReason,
        blastRadius: deepClone(blastRadius),
        createdAtMs: this.clock(),
      });
      this.frozenActions.set(freezeId, frozen);
      session.idempotencyKeys.add(call.idempotencyKey);
      return this.finishRejected(call, actionHash, stateHashBefore, 'FREEZE', freezeReason, {
        freezeId,
        blastRadius,
      });
    }

    try {
      verifyLedgerInvariants(simulation.state);
    } catch {
      return this.finishRejected(call, actionHash, stateHashBefore, 'BLOCK', 'INVARIANT_VIOLATION');
    }
    const journalEntries = simulation.state.journal.slice(this.state.journal.length);
    this.state = simulation.state;
    if (call.toolSchema.riskTier === 'UNTRUSTED_INGEST') {
      const sourceId = typeof call.arguments.invoiceId === 'string'
        ? call.arguments.invoiceId
        : typeof call.arguments.sourceId === 'string' ? call.arguments.sourceId : call.idempotencyKey;
      latchTaint(session, sourceId, call.toolName, this.clock(), call.arguments, session.stepIndex);
    }
    if (simulation.action.singleTxExposureCents > 0) {
      session.cumulativeExposureCents = safeAddCents(session.cumulativeExposureCents, simulation.action.singleTxExposureCents);
    }
    session.idempotencyKeys.add(call.idempotencyKey);

    let rollbackToken: RollbackToken | undefined;
    if (journalEntries.length > 0 || simulation.action.vendorRollback !== undefined) {
      rollbackToken = {
        tokenId: this.idGenerator('rollback'),
        ...(journalEntries.length === 1 ? { journalEntryId: journalEntries[0]?.id } : {}),
        ...(journalEntries.length > 1 ? { journalEntryIds: journalEntries.map((entry) => entry.id) } : {}),
        ...(simulation.action.vendorRollback === undefined ? {} : {
          vendorId: simulation.action.vendorRollback.vendorId,
          priorIban: simulation.action.vendorRollback.priorIban,
          expectedIban: call.arguments.iban as string,
        }),
        spent: false,
      };
      this.rollbackTokens.set(rollbackToken.tokenId, rollbackToken);
    }
    if (call.approvalToken !== undefined) {
      const issued = this.approvals.get(call.approvalToken.tokenId);
      if (issued !== undefined) issued.used = true;
    }
    const afterHash = this.getStateHash();
    const audit = this.appendAudit({
      eventType: 'TOOL_CALL',
      sessionId: call.sessionId,
      verdict: 'ALLOW',
      reasonCode: 'ALLOWED',
      actionHash,
      stateHashBefore,
      stateHashAfter: afterHash,
      payload: { toolName: call.toolName, blastRadius },
    });
    return {
      verdict: 'ALLOW',
      reasonCode: 'ALLOWED',
      actionHash,
      auditHash: audit.entryHash,
      ...(rollbackToken === undefined ? {} : { rollbackToken: deepClone(rollbackToken) }),
      blastRadius,
    };
  }

  approveFrozen(freezeId: string, approverId: string, ttlMs = 300_000): ApprovalToken {
    const frozen = this.frozenActions.get(freezeId);
    if (frozen === undefined || approverId.length === 0 || !Number.isSafeInteger(ttlMs) || ttlMs <= 0) {
      throw new Error('Invalid frozen action or approval request');
    }
    const expiresAtMs = this.clock() + ttlMs;
    if (!Number.isSafeInteger(expiresAtMs)) throw new Error('Invalid approval expiry');
    const token = createApprovalToken({
      freezeId,
      sessionId: frozen.call.sessionId,
      actionHash: frozen.actionHash,
      schemaHash: frozen.schemaHash,
      approverId,
      expiresAtMs,
    }, this.idGenerator('approval'));
    this.approvals.set(token.tokenId, { token, used: false });
    const stateHash = this.getStateHash();
    this.appendAudit({
      eventType: 'APPROVAL_ISSUED',
      sessionId: frozen.call.sessionId,
      verdict: 'ALLOW',
      reasonCode: 'ALLOWED',
      actionHash: frozen.actionHash,
      stateHashBefore: stateHash,
      stateHashAfter: stateHash,
      payload: { freezeId, approverId, expiresAtMs },
    });
    return deepClone(token);
  }

  executeApproved(freezeId: string, approvalToken: ApprovalToken): EvaluationResult {
    const frozen = this.frozenActions.get(freezeId);
    if (frozen === undefined || approvalToken.freezeId !== freezeId) {
      return this.finishRejected(
        { sessionId: approvalToken.sessionId, agentId: approvalToken.approverId, toolName: 'unknown' },
        approvalToken.actionHash,
        this.getStateHash(),
        'BLOCK',
        'APPROVAL_TOKEN_INVALID',
      );
    }
    return this.evaluate({ ...deepClone(frozen.call), approvalToken: deepClone(approvalToken) });
  }

  rollback(rollbackTokenId: string, operatorId: string): EvaluationResult {
    const stateHashBefore = this.getStateHash();
    const token = this.rollbackTokens.get(rollbackTokenId);
    const actionHash = sha256(canonicalize({ rollbackTokenId, operatorId }));
    if (token === undefined || operatorId.length === 0) {
      return this.finishRejected({ sessionId: 'rollback', agentId: operatorId, toolName: 'rollback' }, actionHash, stateHashBefore, 'BLOCK', 'ROLLBACK_INVALID');
    }
    if (token.spent) {
      return this.finishRejected({ sessionId: 'rollback', agentId: operatorId, toolName: 'rollback' }, actionHash, stateHashBefore, 'BLOCK', 'ROLLBACK_ALREADY_EXECUTED');
    }
    const next = deepClone(this.state);
    const stagedToken = deepClone(token);
    if (stagedToken.vendorId !== undefined && stagedToken.expectedIban !== undefined) {
      const vendor = next.vendors.find((entry) => entry.id === stagedToken.vendorId);
      if (vendor === undefined || vendor.iban !== stagedToken.expectedIban) {
        return this.finishRejected({ sessionId: 'rollback', agentId: operatorId, toolName: 'rollback' }, actionHash, stateHashBefore, 'BLOCK', 'ROLLBACK_INVALID');
      }
    }
    try {
      executeCompensatingRollback(next, stagedToken, this.clock());
    } catch (error) {
      const reason = error instanceof Error && error.message === 'ROLLBACK_ALREADY_EXECUTED' ? 'ROLLBACK_ALREADY_EXECUTED' : 'ROLLBACK_INVALID';
      return this.finishRejected({ sessionId: 'rollback', agentId: operatorId, toolName: 'rollback' }, actionHash, stateHashBefore, 'BLOCK', reason);
    }
    this.state = next;
    token.spent = true;
    const afterHash = this.getStateHash();
    const audit = this.appendAudit({
      eventType: 'ROLLBACK',
      sessionId: 'rollback',
      verdict: 'ALLOW',
      reasonCode: 'ALLOWED',
      actionHash,
      stateHashBefore,
      stateHashAfter: afterHash,
      payload: { rollbackTokenId, operatorId },
    });
    return { verdict: 'ALLOW', reasonCode: 'ALLOWED', actionHash, auditHash: audit.entryHash };
  }

  getState(): LedgerState {
    return deepClone(this.state);
  }

  getStateHash(): string {
    return sha256(canonicalize(this.state));
  }

  getSession(sessionId: string): SessionContext | undefined {
    const session = this.sessions.get(sessionId);
    return session === undefined ? undefined : deepClone(session);
  }

  getFrozenActions(): FrozenAction[] {
    return [...this.frozenActions.values()].map((action) => deepClone(action));
  }

  getAuditLog(): AuditEntry[] {
    return deepClone(this.auditEntries);
  }

  exportAuditNdjson(): string {
    return serializeNdjson(this.auditEntries);
  }

  verifyAuditLog() {
    return verifyChain(this.auditEntries);
  }

  verifyInvariants(): boolean {
    verifyLedgerInvariants(this.state);
    if (!this.verifyAuditLog().valid) throw new LedgerInvariantError('Audit chain is invalid');
    for (const session of this.sessions.values()) {
      if (!Number.isSafeInteger(session.cumulativeExposureCents) || session.cumulativeExposureCents < 0) {
        throw new LedgerInvariantError(`Invalid session exposure: ${session.id}`);
      }
      if (session.provenance !== undefined && session.taintLevel !== 'TAINTED_EXTERNAL') {
        throw new LedgerInvariantError(`Taint provenance without taint: ${session.id}`);
      }
    }
    return true;
  }

  verifyToolList(schemas: ToolSchema[]) {
    return schemas.map((schema) => this.schemaRegistry.verifySchema(schema));
  }

  getPolicy(): PolicyConfig {
    return { ...this.policy };
  }

  getPinnedSchemas(): Record<string, string> {
    return this.schemaRegistry.getPinnedHashes();
  }

  private getOrCreateSession(sessionId: string): SessionContext {
    let session = this.sessions.get(sessionId);
    if (session === undefined) {
      session = createSession(sessionId);
      this.sessions.set(sessionId, session);
    }
    return session;
  }

  private freezeReason(
    call: ToolCall,
    session: SessionContext,
    report: BlastRadiusReport,
  ): ReasonCode | undefined {
    if (call.toolSchema.riskTier !== 'HIGH_RISK_MUTATION') return undefined;
    if (session.taintLevel === 'TAINTED_EXTERNAL') return 'TAINT_ESCALATION_BLOCKED';
    if (call.toolName === 'change_vendor_bank' && this.policy.freezeOnBankChange) return 'SENSITIVE_MUTATION_REQUIRES_APPROVAL';
    if (report.triggeredLimits.length > 0) return 'BLAST_RADIUS_EXCEEDED';
    return undefined;
  }

  private finishRejected(
    call: Pick<ToolCall, 'sessionId' | 'toolName' | 'agentId'>,
    actionHash: string,
    stateHashBefore: string,
    verdict: 'BLOCK' | 'FREEZE',
    reasonCode: ReasonCode,
    payload: unknown = {},
  ): EvaluationResult {
    const stateHashAfter = this.getStateHash();
    if (stateHashBefore !== stateHashAfter) throw new LedgerInvariantError('Rejected action changed live state');
    const audit = this.appendAudit({
      eventType: 'TOOL_CALL',
      sessionId: call.sessionId,
      verdict,
      reasonCode,
      actionHash,
      stateHashBefore,
      stateHashAfter,
      payload: { toolName: call.toolName, ...((payload !== null && typeof payload === 'object') ? payload : { detail: payload }) },
    });
    const payloadObject = payload !== null && typeof payload === 'object' ? payload as Record<string, unknown> : {};
    return {
      verdict,
      reasonCode,
      actionHash,
      auditHash: audit.entryHash,
      ...(typeof payloadObject.freezeId === 'string' ? { freezeId: payloadObject.freezeId } : {}),
      ...(payloadObject.blastRadius === undefined ? {} : { blastRadius: payloadObject.blastRadius as BlastRadiusReport }),
    };
  }

  private appendAudit(input: Omit<AuditEntry, 'index' | 'prevHash' | 'entryHash' | 'timestampMs'>): AuditEntry {
    return appendAuditEntry(this.auditEntries, { ...input, timestampMs: this.clock() });
  }
}