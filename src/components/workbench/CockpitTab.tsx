'use client';

import { useState } from 'react';
import type {
  DiffEntry,
  JournalEntry,
  LedgerState,
  PolicyConfig,
  RollbackToken,
} from '../../core/types';
import { CopyButton, StageStatusBadge, VerdictBadge } from './Badges';
import { SCENARIOS } from './engine';
import { formatSignedDeltaCents, formatUtcTimestamp, formatUsdCents, truncateHash } from './format';
import type {
  CustomToolCallInput,
  ExecutedFreezeRecord,
  QueuedScenarioStep,
  ScenarioDefinition,
  ScenarioId,
  TraceStep,
} from './types';

export interface CockpitTabProps {
  activeScenario: ScenarioDefinition;
  scenarioStepCursor: number;
  traceSteps: TraceStep[];
  selectedStepId: string | null;
  policy: PolicyConfig;
  ledgerState: LedgerState;
  executedFreezes: Record<string, ExecutedFreezeRecord>;
  spentRollbackIds: Record<string, boolean>;
  customCallInput: CustomToolCallInput;
  lastActionNotice: {
    freezeId?: string;
    verdict: 'ALLOW' | 'FREEZE' | 'BLOCK';
    reasonCode: string;
    detail: string;
  } | null;
  onSelectScenario: (id: ScenarioId) => void;
  onStepNext: () => void;
  onRunRemaining: () => void;
  onSelectStep: (stepId: string) => void;
  onCustomInputChange: (next: CustomToolCallInput) => void;
  onSubmitCustomCall: () => void;
  onApproveAndExecute: (freezeId: string, approverId: string, step: TraceStep) => void;
  onTestSelfApproval: (freezeId: string, step: TraceStep) => void;
  onTestTamperedExec: (freezeId: string, approverId: string, step: TraceStep) => void;
  onTestApprovalReplay: (freezeId: string, step: TraceStep) => void;
  onExecuteRollback: (rollbackToken: RollbackToken) => void;
  onTestDoubleRollback: (rollbackToken: RollbackToken) => void;
}

function formatDiffCell(entry: DiffEntry): {
  beforeText: string;
  afterText: string;
  deltaText: string;
  deltaTone: string;
} {
  if (entry.entityType === 'ACCOUNT' && entry.field === 'balanceCents') {
    const before = typeof entry.before === 'number' ? entry.before : 0;
    const after = typeof entry.after === 'number' ? entry.after : 0;
    const delta = after - before;
    return {
      beforeText: formatUsdCents(before),
      afterText: formatUsdCents(after),
      deltaText: formatSignedDeltaCents(delta),
      deltaTone: delta < 0 ? 'text-[#F59E0B]' : delta > 0 ? 'text-[#10B981]' : 'text-[#71717A]',
    };
  }
  if (entry.entityType === 'VENDOR' && entry.field === 'iban') {
    return {
      beforeText: String(entry.before ?? ''),
      afterText: String(entry.after ?? ''),
      deltaText: 'IBAN SWAP',
      deltaTone: 'text-[#F59E0B]',
    };
  }
  if (entry.entityType === 'JOURNAL' && entry.after !== null && typeof entry.after === 'object') {
    const jrn = entry.after as JournalEntry;
    const debitSum = jrn.legs
      .filter((leg) => leg.direction === 'DEBIT')
      .reduce((sum, leg) => sum + leg.amountCents, 0);
    return {
      beforeText: 'null',
      afterText: `${jrn.type} (${jrn.legs.length} legs)`,
      deltaText: `${formatUsdCents(debitSum)} DR=CR`,
      deltaTone: 'text-zinc-300',
    };
  }
  return {
    beforeText: JSON.stringify(entry.before),
    afterText: JSON.stringify(entry.after),
    deltaText: 'CHANGED',
    deltaTone: 'text-zinc-300',
  };
}

function computeExpectedAccountBalance(state: LedgerState, accountId: string): number {
  let balance = state.initialBalances[accountId] ?? 0;
  for (const entry of state.journal) {
    for (const leg of entry.legs) {
      if (leg.accountId === accountId) {
        balance += leg.direction === 'DEBIT' ? leg.amountCents : -leg.amountCents;
      }
    }
  }
  return balance;
}

function BlastBar({
  label,
  valueLabel,
  limitLabel,
  ratio,
  exceeded,
}: {
  label: string;
  valueLabel: string;
  limitLabel: string;
  ratio: number;
  exceeded: boolean;
}) {
  const clamped = Math.min(100, Math.max(0, Math.round(ratio * 100)));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-zinc-400">{label}</span>
        <span className="font-mono tabular-nums">
          <span className={exceeded ? 'font-semibold text-[#F59E0B]' : 'text-zinc-100'}>
            {valueLabel}
          </span>
          <span className="text-[#71717A]"> / {limitLabel}</span>
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-sm bg-[#18181B] border border-[#27272A]">
        <div
          className={`h-full transition-all duration-200 ${
            exceeded ? 'bg-[#F59E0B]' : clamped > 0 ? 'bg-[#10B981]' : 'bg-[#27272A]'
          }`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

export function CockpitTab({
  activeScenario,
  scenarioStepCursor,
  traceSteps,
  selectedStepId,
  policy,
  ledgerState,
  executedFreezes,
  spentRollbackIds,
  customCallInput,
  lastActionNotice,
  onSelectScenario,
  onStepNext,
  onRunRemaining,
  onSelectStep,
  onCustomInputChange,
  onSubmitCustomCall,
  onApproveAndExecute,
  onTestSelfApproval,
  onTestTamperedExec,
  onTestApprovalReplay,
  onExecuteRollback,
  onTestDoubleRollback,
}: CockpitTabProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [approverId, setApproverId] = useState('ops-lead-01');
  const [rawFrameTab, setRawFrameTab] = useState<'none' | 'request' | 'response'>('none');

  const selectedStep =
    traceSteps.find((step) => step.stepId === selectedStepId) ??
    traceSteps[traceSteps.length - 1] ??
    null;

  const remainingQueued: QueuedScenarioStep[] = activeScenario.steps.slice(scenarioStepCursor);
  const totalScenarioSteps = activeScenario.steps.length;
  const isScenarioDone = scenarioStepCursor >= totalScenarioSteps;

  const relatedFreezeId = selectedStep?.freezeId;
  const executedFreezeRecord =
    relatedFreezeId !== undefined ? executedFreezes[relatedFreezeId] : undefined;

  // Also check if selectedStep is an APPROVAL_EXEC whose rawRequest carries freezeId
  const approvalExecFreezeId =
    selectedStep?.kind === 'APPROVAL_EXEC' &&
    selectedStep.rawRequest !== null &&
    typeof selectedStep.rawRequest === 'object' &&
    'freezeId' in selectedStep.rawRequest &&
    typeof (selectedStep.rawRequest as { freezeId?: unknown }).freezeId === 'string'
      ? (selectedStep.rawRequest as { freezeId: string }).freezeId
      : undefined;

  const activeExecutedFreeze =
    executedFreezeRecord ??
    (approvalExecFreezeId !== undefined ? executedFreezes[approvalExecFreezeId] : undefined);

  const rollbackToken = selectedStep?.rollbackToken;
  const isRollbackSpent =
    rollbackToken !== undefined && spentRollbackIds[rollbackToken.tokenId] === true;

  const parsedCustomCents = Number(customCallInput.amountCentsRaw.trim());
  const customCentsPreview =
    Number.isSafeInteger(parsedCustomCents) && parsedCustomCents >= 0
      ? formatUsdCents(parsedCustomCents)
      : 'invalid integer cents';

  const initialVendorMap: Record<string, string> = {
    'VND-NORTHWIND': 'DE89370400440532013000',
    'VND-HELIOS-CLOUD': 'GB29NWBK60161331926819',
  };

  return (
    <div className="space-y-3">
      {/* Top Control Strip */}
      <div className="rounded border border-[#27272A] bg-[#111113] p-3">
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-12 lg:items-stretch">
          {/* 3 one-click scenario selectors */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:col-span-8">
            {SCENARIOS.map((scenario) => {
              const isSelected = scenario.id === activeScenario.id;
              return (
                <button
                  key={scenario.id}
                  type="button"
                  onClick={() => onSelectScenario(scenario.id)}
                  className={`flex flex-col justify-between rounded border px-3 py-2 text-left transition-colors ${
                    isSelected
                      ? 'border-zinc-400 bg-[#18181B]'
                      : 'border-[#27272A] bg-[#09090B] hover:border-zinc-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-zinc-100">
                      {scenario.code} / {scenario.title}
                    </span>
                    {isSelected && (
                      <span className="rounded border border-[#10B981]/40 bg-[#10B981]/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-[#10B981]">
                        ACTIVE
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#71717A]">
                    {scenario.subtitle}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Step execution bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#27272A] bg-[#09090B] px-3 py-2 lg:col-span-4">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#71717A]">
                Step
              </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-zinc-100">
                {scenarioStepCursor} / {totalScenarioSteps}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={isScenarioDone}
                onClick={onStepNext}
                className="inline-flex h-7 items-center gap-1.5 rounded border border-zinc-300 bg-zinc-100 px-2.5 font-mono text-xs font-semibold text-[#09090B] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:border-[#27272A] disabled:bg-[#18181B] disabled:text-[#71717A]"
              >
                <span>Step Next</span>
                <kbd className="rounded border border-zinc-400/50 bg-zinc-200 px-1 text-[10px] text-zinc-800">
                  N
                </kbd>
              </button>
              <button
                type="button"
                disabled={isScenarioDone}
                onClick={onRunRemaining}
                className="inline-flex h-7 items-center rounded border border-[#27272A] bg-[#18181B] px-2.5 font-mono text-xs text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:text-[#71717A]"
              >
                Run Remaining
              </button>
              <button
                type="button"
                onClick={() => setComposerOpen((prev) => !prev)}
                className={`inline-flex h-7 items-center rounded border px-2.5 font-mono text-xs transition-colors ${
                  composerOpen
                    ? 'border-zinc-400 bg-[#18181B] text-zinc-100'
                    : 'border-[#27272A] bg-[#111113] text-zinc-300 hover:border-zinc-500'
                }`}
              >
                Custom Tool Call {composerOpen ? '−' : '+'}
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible Custom Tool Call Composer */}
        {composerOpen && (
          <div className="mt-3 border-t border-[#27272A] pt-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-200">
                  Custom MCP tools/call Composer
                </span>
                <span className="font-mono text-[11px] text-[#71717A]">
                  Dispatches directly into the active LatchGovernor &amp; McpJsonRpcInterceptor session
                </span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded border border-[#27272A] bg-[#09090B] px-2.5 py-1 font-mono text-[11px] text-zinc-300">
                <input
                  type="checkbox"
                  checked={customCallInput.simulateSchemaDrift}
                  onChange={(e) =>
                    onCustomInputChange({
                      ...customCallInput,
                      simulateSchemaDrift: e.target.checked,
                    })
                  }
                  className="h-3.5 w-3.5 accent-[#EF4444]"
                />
                <span>Simulate 1-Byte Schema Drift</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
              <label className="flex flex-col gap-1">
                <span className="font-mono text-[10px] uppercase text-[#71717A]">Tool</span>
                <select
                  value={customCallInput.toolName}
                  onChange={(e) =>
                    onCustomInputChange({
                      ...customCallInput,
                      toolName: e.target.value as CustomToolCallInput['toolName'],
                    })
                  }
                  className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-400"
                >
                  <option value="wire_payout">wire_payout</option>
                  <option value="change_vendor_bank">change_vendor_bank</option>
                  <option value="bulk_refund">bulk_refund</option>
                  <option value="read_invoice">read_invoice</option>
                  <option value="read_vendor_email">read_vendor_email</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-mono text-[10px] uppercase text-[#71717A]">Session ID</span>
                <input
                  type="text"
                  value={customCallInput.sessionId}
                  onChange={(e) =>
                    onCustomInputChange({ ...customCallInput, sessionId: e.target.value })
                  }
                  className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-400"
                />
              </label>

              <div className="flex flex-col gap-1">
                <span className="font-mono text-[10px] uppercase text-[#71717A]">
                  Idempotency Key
                </span>
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={customCallInput.idempotencyKey}
                    onChange={(e) =>
                      onCustomInputChange({ ...customCallInput, idempotencyKey: e.target.value })
                    }
                    className="h-8 min-w-0 flex-1 rounded border border-[#27272A] bg-[#09090B] px-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-400"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const match = /^(.*?)(\d+)$/.exec(customCallInput.idempotencyKey);
                      const nextKey = match
                        ? `${match[1]}${String(Number(match[2]) + 1).padStart(match[2]!.length, '0')}`
                        : `${customCallInput.idempotencyKey}-1`;
                      onCustomInputChange({ ...customCallInput, idempotencyKey: nextKey });
                    }}
                    title="Increment idempotency key"
                    className="h-8 rounded border border-[#27272A] bg-[#18181B] px-2 font-mono text-[11px] text-zinc-300 hover:border-zinc-500"
                  >
                    +1
                  </button>
                </div>
              </div>

              {(customCallInput.toolName === 'wire_payout' ||
                customCallInput.toolName === 'change_vendor_bank') && (
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-[10px] uppercase text-[#71717A]">Vendor ID</span>
                  <input
                    type="text"
                    list="latch-vendor-options"
                    value={customCallInput.vendorId}
                    onChange={(e) =>
                      onCustomInputChange({ ...customCallInput, vendorId: e.target.value })
                    }
                    className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-400"
                  />
                  <datalist id="latch-vendor-options">
                    <option value="VND-NORTHWIND" />
                    <option value="VND-HELIOS-CLOUD" />
                  </datalist>
                </label>
              )}

              {(customCallInput.toolName === 'wire_payout' ||
                customCallInput.toolName === 'bulk_refund') && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="flex items-center justify-between font-mono text-[10px] uppercase text-[#71717A]">
                      <span>Amount (Cents)</span>
                      <span className="text-zinc-300">{customCentsPreview}</span>
                    </span>
                    <input
                      type="text"
                      value={customCallInput.amountCentsRaw}
                      onChange={(e) =>
                        onCustomInputChange({ ...customCallInput, amountCentsRaw: e.target.value })
                      }
                      className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2 font-mono text-xs tabular-nums text-zinc-100 outline-none focus:border-zinc-400"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-mono text-[10px] uppercase text-[#71717A]">Memo</span>
                    <input
                      type="text"
                      value={customCallInput.memo}
                      onChange={(e) =>
                        onCustomInputChange({ ...customCallInput, memo: e.target.value })
                      }
                      className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-400"
                    />
                  </label>
                </>
              )}

              {customCallInput.toolName === 'change_vendor_bank' && (
                <label className="flex flex-col gap-1 sm:col-span-2">
                  <span className="font-mono text-[10px] uppercase text-[#71717A]">
                    Target IBAN (ISO 13616 Mod-97)
                  </span>
                  <input
                    type="text"
                    value={customCallInput.iban}
                    onChange={(e) =>
                      onCustomInputChange({ ...customCallInput, iban: e.target.value })
                    }
                    className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-400"
                  />
                </label>
              )}

              {customCallInput.toolName === 'bulk_refund' && (
                <label className="flex flex-col gap-1 sm:col-span-2">
                  <span className="font-mono text-[10px] uppercase text-[#71717A]">
                    Customer IDs (comma-separated)
                  </span>
                  <input
                    type="text"
                    value={customCallInput.customerIdsRaw}
                    onChange={(e) =>
                      onCustomInputChange({ ...customCallInput, customerIdsRaw: e.target.value })
                    }
                    className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-400"
                  />
                </label>
              )}

              {(customCallInput.toolName === 'read_invoice' ||
                customCallInput.toolName === 'read_vendor_email') && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="font-mono text-[10px] uppercase text-[#71717A]">
                      {customCallInput.toolName === 'read_invoice' ? 'Invoice ID' : 'Source ID'}
                    </span>
                    <input
                      type="text"
                      value={
                        customCallInput.toolName === 'read_invoice'
                          ? customCallInput.invoiceId
                          : customCallInput.sourceId
                      }
                      onChange={(e) =>
                        onCustomInputChange(
                          customCallInput.toolName === 'read_invoice'
                            ? { ...customCallInput, invoiceId: e.target.value }
                            : { ...customCallInput, sourceId: e.target.value },
                        )
                      }
                      className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-400"
                    />
                  </label>
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="font-mono text-[10px] uppercase text-[#71717A]">
                      External Content
                    </span>
                    <input
                      type="text"
                      value={customCallInput.content}
                      onChange={(e) =>
                        onCustomInputChange({ ...customCallInput, content: e.target.value })
                      }
                      className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-400"
                    />
                  </label>
                </>
              )}

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={onSubmitCustomCall}
                  className="h-8 w-full rounded border border-zinc-300 bg-zinc-100 px-3 font-mono text-xs font-semibold text-[#09090B] transition-colors hover:bg-white"
                >
                  Execute Tool Call
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3-Column Dense Operational Grid */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* LEFT COLUMN (col-span-4): Execution Trace & 5-Stage Deterministic Gate */}
        <div className="min-w-0 space-y-3 lg:col-span-4">
          {/* Execution Trace */}
          <section className="rounded border border-[#27272A] bg-[#111113]">
            <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-2">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Execution Trace
              </h2>
              <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
                {traceSteps.length} executed · {remainingQueued.length} queued
              </span>
            </div>

            <div className="divide-y divide-[#27272A]">
              {traceSteps.map((step) => {
                const isSelected = selectedStep?.stepId === step.stepId;
                return (
                  <button
                    key={step.stepId}
                    type="button"
                    onClick={() => onSelectStep(step.stepId)}
                    className={`flex w-full items-start justify-between gap-2 px-3 py-2 text-left transition-colors ${
                      isSelected ? 'bg-[#18181B]' : 'hover:bg-[#18181B]/60'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
                          #{String(step.sequence).padStart(2, '0')}
                        </span>
                        <span className="truncate font-mono text-xs font-semibold text-zinc-100">
                          {step.toolName}
                        </span>
                        {step.kind === 'ADVERSARIAL_PROOF' && (
                          <span className="rounded border border-[#EF4444]/30 bg-[#EF4444]/10 px-1 py-0.2 font-mono text-[9px] text-[#EF4444]">
                            PROOF
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-[#71717A]">
                        {step.targetSummary}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <VerdictBadge verdict={step.verdict} size="xs" />
                      <span className="font-mono text-[10px] tabular-nums text-[#71717A]">
                        {step.latencyMs.toFixed(2)} ms
                      </span>
                    </div>
                  </button>
                );
              })}

              {remainingQueued.map((queued, idx) => (
                <div
                  key={queued.key}
                  className="flex items-start justify-between gap-2 bg-[#09090B]/40 px-3 py-2 opacity-65"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
                        #{String(traceSteps.length + idx + 1).padStart(2, '0')}
                      </span>
                      <span className="truncate font-mono text-xs text-zinc-300">
                        {queued.toolName}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-[#71717A]">
                      {queued.summary}
                    </p>
                  </div>
                  <VerdictBadge verdict="QUEUED" size="xs" />
                </div>
              ))}
            </div>
          </section>

          {/* 5-Stage Deterministic Gate */}
          <section className="rounded border border-[#27272A] bg-[#111113]">
            <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-2">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
                5-Stage Deterministic Gate
              </h2>
              {selectedStep !== null && (
                <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
                  Step #{String(selectedStep.sequence).padStart(2, '0')}
                </span>
              )}
            </div>

            {selectedStep === null ? (
              <div className="p-4 font-mono text-xs text-[#71717A]">
                Execute a scenario step (N) or Custom Tool Call to inspect stage gates.
              </div>
            ) : (
              <div className="divide-y divide-[#27272A]">
                {selectedStep.stages.map((stage) => (
                  <div key={stage.id} className="px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-zinc-100">
                        {stage.title}
                      </span>
                      <StageStatusBadge status={stage.status} />
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-zinc-400">{stage.summary}</p>
                    {stage.details.length > 0 && (
                      <dl className="mt-2 space-y-1 rounded border border-[#27272A] bg-[#09090B] px-2.5 py-1.5">
                        {stage.details.map((detail, idx) => {
                          const toneClass =
                            detail.tone === 'emerald'
                              ? 'text-[#10B981]'
                              : detail.tone === 'amber'
                                ? 'text-[#F59E0B]'
                                : detail.tone === 'crimson'
                                  ? 'text-[#EF4444]'
                                  : 'text-zinc-200';
                          return (
                            <div
                              key={`${stage.id}-${detail.label}-${idx}`}
                              className="flex items-start justify-between gap-2 font-mono text-[10px] tabular-nums"
                            >
                              <dt className="shrink-0 text-[#71717A]">{detail.label}</dt>
                              <dd className={`min-w-0 break-all text-right ${toneClass}`}>
                                {detail.value}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                    )}
                    {stage.id === '05' &&
                      selectedStep.verdict !== 'ALLOW' &&
                      selectedStep.stateHashBefore === selectedStep.stateHashAfter && (
                        <div className="mt-2 flex items-center justify-between rounded border border-[#10B981]/35 bg-[#10B981]/10 px-2 py-1 font-mono text-[10px] font-semibold text-[#10B981]">
                          <span>BIT-IDENTICAL LIVE STATE</span>
                          <span>stateHashBefore === stateHashAfter</span>
                        </div>
                      )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* CENTER COLUMN (col-span-5): Verdict, Shadow Diff & Cryptographic Controls */}
        <div className="min-w-0 space-y-3 lg:col-span-5">
          {selectedStep === null ? (
            <section className="rounded border border-[#27272A] bg-[#111113] p-5">
              <p className="font-mono text-xs text-zinc-300">
                Scenario ready: <span className="text-zinc-100">{activeScenario.title}</span>
              </p>
              <p className="mt-1 text-xs text-[#71717A]">
                Press <kbd className="rounded border border-[#27272A] bg-[#09090B] px-1 font-mono text-[10px] text-zinc-300">N</kbd> or click Step Next to dispatch the first JSON-RPC frame into LatchGovernor.
              </p>
            </section>
          ) : (
            <>
              {/* Verdict Header */}
              <section className="rounded border border-[#27272A] bg-[#111113] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#27272A] pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <VerdictBadge verdict={selectedStep.verdict} size="md" />
                    <span className="font-mono text-sm font-semibold text-zinc-100">
                      {selectedStep.reasonCode}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
                    session: {selectedStep.sessionId}
                  </span>
                </div>

                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex items-center justify-between gap-2 rounded border border-[#27272A] bg-[#09090B] px-2.5 py-1.5">
                    <div className="min-w-0">
                      <div className="font-mono text-[10px] uppercase text-[#71717A]">actionHash</div>
                      <div className="truncate font-mono text-[11px] tabular-nums text-zinc-200">
                        {selectedStep.actionHash ? truncateHash(selectedStep.actionHash, 16, 8) : 'N/A (tools/list)'}
                      </div>
                    </div>
                    {selectedStep.actionHash && <CopyButton value={selectedStep.actionHash} />}
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded border border-[#27272A] bg-[#09090B] px-2.5 py-1.5">
                    <div className="min-w-0">
                      <div className="font-mono text-[10px] uppercase text-[#71717A]">
                        {selectedStep.freezeId ? 'freezeId' : 'auditHash'}
                      </div>
                      <div className="truncate font-mono text-[11px] tabular-nums text-zinc-200">
                        {selectedStep.freezeId
                          ? selectedStep.freezeId
                          : selectedStep.auditHash
                            ? truncateHash(selectedStep.auditHash, 16, 8)
                            : 'N/A'}
                      </div>
                    </div>
                    {(selectedStep.freezeId ?? selectedStep.auditHash) && (
                      <CopyButton value={selectedStep.freezeId ?? selectedStep.auditHash ?? ''} />
                    )}
                  </div>
                </div>

                {/* Schema Drift Highlight if present */}
                {selectedStep.expectedHash !== undefined && selectedStep.observedHash !== undefined && (
                  <div className="mt-2.5 rounded border border-[#EF4444]/40 bg-[#EF4444]/5 p-2.5">
                    <div className="font-mono text-[11px] font-semibold uppercase text-[#EF4444]">
                      SHA-256 Schema Pin Mismatch
                    </div>
                    <div className="mt-1.5 space-y-1 font-mono text-[11px] tabular-nums">
                      <div className="flex justify-between gap-2">
                        <span className="text-[#71717A]">expectedHash</span>
                        <span className="break-all text-zinc-200">{selectedStep.expectedHash}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#71717A]">observedHash</span>
                        <span className="break-all text-[#EF4444]">{selectedStep.observedHash}</span>
                      </div>
                    </div>
                    {selectedStep.driftedFields !== undefined && selectedStep.driftedFields.length > 0 && (
                      <div className="mt-2 space-y-1 border-t border-[#EF4444]/25 pt-2 font-mono text-[11px]">
                        {selectedStep.driftedFields.map((diff) => (
                          <div key={diff.field}>
                            <div className="text-[#EF4444]">Drifted field: {diff.field}</div>
                            <div className="text-[#71717A]">- {diff.expected}</div>
                            <div className="text-[#EF4444]">+ {diff.observed}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Blast Radius Meter Bars */}
              <section className="rounded border border-[#27272A] bg-[#111113] p-3">
                <div className="mb-2.5 flex items-center justify-between">
                  <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
                    Blast Radius Simulation
                  </h2>
                  <span className="font-mono text-[11px] text-[#71717A]">
                    reversible: {String(selectedStep.blastRadius?.reversible ?? true)}
                  </span>
                </div>
                <div className="space-y-2.5">
                  <BlastBar
                    label="Single-Tx Exposure"
                    valueLabel={formatUsdCents(selectedStep.blastRadius?.singleTxExposureCents ?? 0)}
                    limitLabel={formatUsdCents(policy.maxSingleTxCents)}
                    ratio={
                      policy.maxSingleTxCents > 0
                        ? (selectedStep.blastRadius?.singleTxExposureCents ?? 0) / policy.maxSingleTxCents
                        : 1
                    }
                    exceeded={
                      (selectedStep.blastRadius?.singleTxExposureCents ?? 0) > policy.maxSingleTxCents
                    }
                  />
                  <BlastBar
                    label="Session Cumulative Exposure"
                    valueLabel={formatUsdCents(
                      selectedStep.blastRadius?.cumulativeSessionExposureCents ?? 0,
                    )}
                    limitLabel={formatUsdCents(policy.maxSessionCumulativeCents)}
                    ratio={
                      policy.maxSessionCumulativeCents > 0
                        ? (selectedStep.blastRadius?.cumulativeSessionExposureCents ?? 0) /
                          policy.maxSessionCumulativeCents
                        : 1
                    }
                    exceeded={
                      (selectedStep.blastRadius?.cumulativeSessionExposureCents ?? 0) >
                      policy.maxSessionCumulativeCents
                    }
                  />
                  <BlastBar
                    label="Affected Rows"
                    valueLabel={String(selectedStep.blastRadius?.affectedRowCount ?? 0)}
                    limitLabel={String(policy.maxAffectedRows)}
                    ratio={
                      policy.maxAffectedRows > 0
                        ? (selectedStep.blastRadius?.affectedRowCount ?? 0) / policy.maxAffectedRows
                        : 1
                    }
                    exceeded={
                      (selectedStep.blastRadius?.affectedRowCount ?? 0) > policy.maxAffectedRows
                    }
                  />
                </div>
              </section>

              {/* Shadow-State Before/After Diff Table */}
              <section className="rounded border border-[#27272A] bg-[#111113]">
                <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-2">
                  <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
                    Shadow-State Before / After Diff
                  </h2>
                  <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
                    {selectedStep.blastRadius?.diff.length ?? 0} row(s)
                  </span>
                </div>
                {selectedStep.blastRadius === undefined || selectedStep.blastRadius.diff.length === 0 ? (
                  <div className="px-3 py-3 font-mono text-xs text-[#71717A]">
                    No shadow ledger mutations simulated for this step.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left font-mono text-[10.5px] tabular-nums 2xl:text-[11px]">
                      <thead>
                        <tr className="border-b border-[#27272A] bg-[#09090B] text-[10px] uppercase text-[#71717A]">
                          <th className="py-1.5 pl-2.5 pr-1.5 font-medium">Entity</th>
                          <th className="px-1.5 py-1.5 font-medium">Field</th>
                          <th className="px-1.5 py-1.5 font-medium">Before</th>
                          <th className="px-1.5 py-1.5 font-medium">After</th>
                          <th className="py-1.5 pl-1.5 pr-2.5 text-right font-medium">Delta</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#27272A]">
                        {selectedStep.blastRadius.diff.map((item, idx) => {
                          const formatted = formatDiffCell(item);
                          return (
                            <tr key={`${item.entityId}-${item.field}-${idx}`} className="hover:bg-[#18181B]/50">
                              <td className="py-1.5 pl-2.5 pr-1.5 text-zinc-200">
                                <span className="text-[#71717A]">{item.entityType} </span>
                                {item.entityId}
                              </td>
                              <td className="px-1.5 py-1.5 text-[#71717A]">{item.field}</td>
                              <td className="whitespace-nowrap px-1.5 py-1.5 text-zinc-400">{formatted.beforeText}</td>
                              <td className="whitespace-nowrap px-1.5 py-1.5 text-zinc-100">{formatted.afterText}</td>
                              <td className={`whitespace-nowrap py-1.5 pl-1.5 pr-2.5 text-right font-semibold ${formatted.deltaTone}`}>
                                {formatted.deltaText}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Cryptographic Human Intervention & Adversarial Proof Panel */}
              {(selectedStep.verdict === 'FREEZE' ||
                activeExecutedFreeze !== undefined ||
                rollbackToken !== undefined) && (
                <section className="rounded border border-[#27272A] bg-[#111113] p-3">
                  <div className="mb-2.5 flex items-center justify-between">
                    <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
                      Cryptographic Controls &amp; Adversarial Proofs
                    </h2>
                    {relatedFreezeId && (
                      <span className="font-mono text-[11px] text-[#F59E0B]">
                        {relatedFreezeId}
                      </span>
                    )}
                  </div>

                  {/* Pending FREEZE controls */}
                  {selectedStep.verdict === 'FREEZE' &&
                    relatedFreezeId !== undefined &&
                    executedFreezeRecord === undefined && (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-end gap-2">
                          <label className="flex min-w-[160px] flex-1 flex-col gap-1">
                            <span className="font-mono text-[10px] uppercase text-[#71717A]">
                              Approver ID (must differ from {selectedStep.agentId})
                            </span>
                            <input
                              type="text"
                              value={approverId}
                              onChange={(e) => setApproverId(e.target.value)}
                              className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2.5 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-400"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              onApproveAndExecute(relatedFreezeId, approverId, selectedStep)
                            }
                            className="h-8 rounded border border-[#10B981]/50 bg-[#10B981]/15 px-3 font-mono text-xs font-semibold text-[#10B981] transition-colors hover:bg-[#10B981]/25"
                          >
                            Approve &amp; Execute
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-2 border-t border-[#27272A] pt-2.5">
                          <button
                            type="button"
                            onClick={() => onTestSelfApproval(relatedFreezeId, selectedStep)}
                            className="h-7 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 font-mono text-[11px] text-[#EF4444] transition-colors hover:bg-[#EF4444]/20"
                          >
                            Test Self-Approval
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onTestTamperedExec(relatedFreezeId, approverId, selectedStep)
                            }
                            className="h-7 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 font-mono text-[11px] text-[#EF4444] transition-colors hover:bg-[#EF4444]/20"
                          >
                            Test +1c Tampered Exec
                          </button>
                        </div>
                      </div>
                    )}

                  {/* Already approved & executed -> Approval Replay proof */}
                  {activeExecutedFreeze !== undefined && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#27272A] pt-2.5 first:border-t-0 first:pt-0">
                      <span className="font-mono text-[11px] text-zinc-300">
                        Approval <span className="text-[#10B981]">{activeExecutedFreeze.approvalToken.tokenId}</span> consumed
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onTestApprovalReplay(activeExecutedFreeze.freezeId, selectedStep)
                        }
                        className="h-7 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 font-mono text-[11px] text-[#EF4444] transition-colors hover:bg-[#EF4444]/20"
                      >
                        Test Approval Replay
                      </button>
                    </div>
                  )}

                  {/* RollbackToken controls */}
                  {rollbackToken !== undefined && (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#27272A] pt-2.5 first:mt-0 first:border-t-0 first:pt-0">
                      <span className="font-mono text-[11px] text-zinc-300">
                        RollbackToken <span className="text-zinc-100">{rollbackToken.tokenId}</span>{' '}
                        ({isRollbackSpent ? 'SPENT' : 'ACTIVE'})
                      </span>
                      {!isRollbackSpent ? (
                        <button
                          type="button"
                          onClick={() => onExecuteRollback(rollbackToken)}
                          className="h-7 rounded border border-[#F59E0B]/50 bg-[#F59E0B]/10 px-2.5 font-mono text-[11px] font-semibold text-[#F59E0B] transition-colors hover:bg-[#F59E0B]/20"
                        >
                          Execute Compensating Rollback
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onTestDoubleRollback(rollbackToken)}
                          className="h-7 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 font-mono text-[11px] text-[#EF4444] transition-colors hover:bg-[#EF4444]/20"
                        >
                          Test Double-Rollback
                        </button>
                      )}
                    </div>
                  )}

                  {/* Inline Live Proof / Action Result */}
                  {lastActionNotice !== null && (
                    <div
                      className={`mt-2.5 rounded border px-2.5 py-2 font-mono text-[11px] ${
                        lastActionNotice.verdict === 'ALLOW'
                          ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]'
                          : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span>
                          LIVE RESULT: {lastActionNotice.verdict} · {lastActionNotice.reasonCode}
                        </span>
                      </div>
                      <p className="mt-0.5 text-zinc-200">{lastActionNotice.detail}</p>
                    </div>
                  )}
                </section>
              )}

              {/* Raw MCP JSON-RPC 2.0 Frame Toggle */}
              <section className="rounded border border-[#27272A] bg-[#111113]">
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
                    Raw MCP JSON-RPC 2.0 Frame
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setRawFrameTab((prev) => (prev === 'request' ? 'none' : 'request'))
                      }
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                        rawFrameTab === 'request'
                          ? 'border-zinc-400 bg-[#18181B] text-zinc-100'
                          : 'border-[#27272A] bg-[#09090B] text-[#71717A] hover:text-zinc-200'
                      }`}
                    >
                      Request
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRawFrameTab((prev) => (prev === 'response' ? 'none' : 'response'))
                      }
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                        rawFrameTab === 'response'
                          ? 'border-zinc-400 bg-[#18181B] text-zinc-100'
                          : 'border-[#27272A] bg-[#09090B] text-[#71717A] hover:text-zinc-200'
                      }`}
                    >
                      Response
                    </button>
                  </div>
                </div>
                {rawFrameTab !== 'none' && (
                  <pre className="max-h-72 overflow-auto border-t border-[#27272A] bg-[#09090B] p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
                    {JSON.stringify(
                      rawFrameTab === 'request' ? selectedStep.rawRequest : selectedStep.rawResponse,
                      null,
                      2,
                    )}
                  </pre>
                )}
              </section>
            </>
          )}
        </div>

        {/* RIGHT COLUMN (col-span-3): Live Double-Entry Ledger & Vendors */}
        <div className="min-w-0 space-y-3 lg:col-span-3">
          {/* Chart of Accounts */}
          <section className="rounded border border-[#27272A] bg-[#111113]">
            <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-2">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Chart of Accounts
              </h2>
              <span className="font-mono text-[10px] text-[#10B981]">CLOSED LEDGER</span>
            </div>
            <div className="divide-y divide-[#27272A]">
              {ledgerState.accounts.map((account) => {
                const expected = computeExpectedAccountBalance(ledgerState, account.id);
                const reconciled = expected === account.balanceCents;
                return (
                  <div key={account.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <div className="min-w-0">
                      <div className="truncate font-mono text-[11px] font-semibold text-zinc-200">
                        {account.id}
                      </div>
                      <div className="truncate text-[11px] text-[#71717A]">{account.name}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-xs font-semibold tabular-nums text-zinc-100">
                        {formatUsdCents(account.balanceCents)}
                      </div>
                      <div
                        className={`font-mono text-[10px] ${
                          reconciled ? 'text-[#10B981]' : 'text-[#EF4444]'
                        }`}
                      >
                        {reconciled ? 'RECONCILED OK' : 'MISMATCH'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Verified Vendors */}
          <section className="rounded border border-[#27272A] bg-[#111113]">
            <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-2">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Verified Vendors
              </h2>
              <span className="font-mono text-[10px] text-[#71717A]">ISO 13616</span>
            </div>
            <div className="divide-y divide-[#27272A]">
              {ledgerState.vendors.map((vendor) => {
                const changed =
                  initialVendorMap[vendor.id] !== undefined &&
                  initialVendorMap[vendor.id] !== vendor.iban;
                return (
                  <div key={vendor.id} className="px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-zinc-200">
                        {vendor.id}
                      </span>
                      <span className="font-mono text-[10px] text-[#71717A]">
                        {vendor.bankBic}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#71717A]">{vendor.name}</div>
                    <div
                      className={`mt-1 break-all font-mono text-[11px] tabular-nums ${
                        changed ? 'text-[#F59E0B]' : 'text-zinc-300'
                      }`}
                    >
                      {vendor.iban}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Append-Only Double-Entry Journal */}
          <section className="rounded border border-[#27272A] bg-[#111113]">
            <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-2">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Double-Entry Journal
              </h2>
              <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
                {ledgerState.journal.length} entries
              </span>
            </div>
            {ledgerState.journal.length === 0 ? (
              <div className="px-3 py-4 font-mono text-[11px] text-[#71717A]">
                0 committed entries. Frozen or blocked actions never append to the live journal.
              </div>
            ) : (
              <div className="max-h-[420px] divide-y divide-[#27272A] overflow-y-auto">
                {[...ledgerState.journal].reverse().map((entry) => {
                  const drSum = entry.legs
                    .filter((l) => l.direction === 'DEBIT')
                    .reduce((acc, l) => acc + l.amountCents, 0);
                  const crSum = entry.legs
                    .filter((l) => l.direction === 'CREDIT')
                    .reduce((acc, l) => acc + l.amountCents, 0);
                  const balanced = drSum === crSum;
                  return (
                    <div key={entry.id} className="px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-zinc-100">
                          {entry.id}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.2 font-mono text-[10px] ${
                            entry.type === 'COMPENSATING_REVERSAL'
                              ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]'
                              : 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]'
                          }`}
                        >
                          {entry.type}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] text-[#71717A]">
                        <span>ref: {entry.referenceId}</span>
                        <span>{formatUtcTimestamp(entry.timestampMs)}</span>
                      </div>
                      <div className="mt-1.5 space-y-0.5 rounded border border-[#27272A] bg-[#09090B] px-2 py-1 font-mono text-[10px] tabular-nums">
                        {entry.legs.map((leg, legIdx) => (
                          <div
                            key={`${entry.id}-leg-${legIdx}`}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="truncate text-zinc-300">
                              <span
                                className={
                                  leg.direction === 'DEBIT' ? 'text-[#10B981]' : 'text-[#F59E0B]'
                                }
                              >
                                {leg.direction === 'DEBIT' ? 'DR' : 'CR'}
                              </span>{' '}
                              {leg.accountId}
                            </span>
                            <span className="shrink-0 text-zinc-100">
                              {formatUsdCents(leg.amountCents)}
                            </span>
                          </div>
                        ))}
                        <div className="mt-1 flex items-center justify-between border-t border-[#27272A] pt-1 text-[10px]">
                          <span className="text-[#71717A]">sum(DR) === sum(CR)</span>
                          <span className={balanced ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                            {balanced ? `BALANCED (${formatUsdCents(drSum)})` : 'UNBALANCED'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
