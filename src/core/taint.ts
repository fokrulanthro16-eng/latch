import { canonicalize, sha256 } from './crypto';
import type { ApprovalToken, ReasonCode, SessionContext, TaintProvenance, ToolCall } from './types';

export function createSession(id: string): SessionContext {
  return {
    id,
    taintLevel: 'CLEAN',
    stepIndex: 0,
    cumulativeExposureCents: 0,
    idempotencyKeys: new Set<string>(),
  };
}

export function latchTaint(
  session: SessionContext,
  sourceId: string,
  toolName: string,
  ingestedAtMs: number,
  content: unknown,
  stepIndex?: number,
): TaintProvenance {
  session.stepIndex = stepIndex ?? session.stepIndex + 1;
  if (session.taintLevel === 'TAINTED_EXTERNAL' && session.provenance !== undefined) {
    return session.provenance;
  }
  const provenance = Object.freeze({
    sourceId,
    toolName,
    stepIndex: session.stepIndex,
    ingestedAtMs,
    contentHash: sha256(canonicalize(content)),
  });
  session.taintLevel = 'TAINTED_EXTERNAL';
  session.provenance = provenance;
  return provenance;
}

export interface ApprovalBinding {
  freezeId: string;
  sessionId: string;
  actionHash: string;
  schemaHash: string;
  approverId: string;
  expiresAtMs: number;
}

export function approvalTokenDigest(binding: ApprovalBinding): string {
  return sha256(canonicalize({
    freezeId: binding.freezeId,
    sessionId: binding.sessionId,
    actionHash: binding.actionHash,
    schemaHash: binding.schemaHash,
    approverId: binding.approverId,
    expiresAtMs: binding.expiresAtMs,
  }));
}

export function createApprovalToken(
  binding: ApprovalBinding,
  tokenId: string,
): ApprovalToken {
  return { ...binding, tokenId, tokenDigest: approvalTokenDigest(binding) };
}

export interface ApprovalExpectation {
  freezeId: string;
  sessionId: string;
  actionHash: string;
  schemaHash: string;
  agentId: string;
  now: number;
}

export function validateApprovalToken(
  token: ApprovalToken,
  expected: ApprovalExpectation,
  consumedTokenIds: Set<string>,
): ReasonCode | undefined {
  if (token.approverId === expected.agentId) return 'SELF_APPROVAL_FORBIDDEN';
  if (token.expiresAtMs < expected.now) return 'APPROVAL_TOKEN_EXPIRED';
  if (
    token.freezeId !== expected.freezeId ||
    token.sessionId !== expected.sessionId ||
    token.actionHash !== expected.actionHash ||
    token.schemaHash !== expected.schemaHash ||
    approvalTokenDigest(token) !== token.tokenDigest
  ) return 'APPROVAL_TOKEN_INVALID';
  if (consumedTokenIds.has(token.tokenId)) return 'APPROVAL_TOKEN_REPLAY';
  return undefined;
}

export function callIsHighRisk(call: ToolCall): boolean {
  return call.toolSchema.riskTier === 'HIGH_RISK_MUTATION';
}