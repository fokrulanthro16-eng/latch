'use client';

import { useEffect, useState } from 'react';
import type { TaintLevel, TaintProvenance } from '../../core/types';
import { LatchLogoMark } from './Badges';
import { formatUtcTimestamp, formatUsdCents, truncateHash } from './format';

export interface TopTelemetryBarProps {
  taintLevel: TaintLevel;
  taintProvenance?: TaintProvenance;
  invariantsValid: boolean;
  auditChainValid: boolean;
  auditCount: number;
  brokenAtIndex?: number;
  operatingBalanceCents: number;
  rootHash: string;
  policyOpen: boolean;
  hasCustomPolicy: boolean;
  onTogglePolicy: () => void;
  onExportEvidence: () => void;
  onReset: () => void;
}

export function TopTelemetryBar({
  taintLevel,
  taintProvenance,
  invariantsValid,
  auditChainValid,
  auditCount,
  brokenAtIndex,
  operatingBalanceCents,
  rootHash,
  policyOpen,
  hasCustomPolicy,
  onTogglePolicy,
  onExportEvidence,
  onReset,
}: TopTelemetryBarProps) {
  const [copiedHash, setCopiedHash] = useState(false);
  const [showTaintDetail, setShowTaintDetail] = useState(false);

  useEffect(() => {
    if (!copiedHash) return;
    const timer = window.setTimeout(() => setCopiedHash(false), 1400);
    return () => window.clearTimeout(timer);
  }, [copiedHash]);

  async function handleCopyRoot() {
    try {
      await navigator.clipboard.writeText(rootHash);
      setCopiedHash(true);
    } catch {
      setCopiedHash(false);
    }
  }

  return (
    <header className="sticky top-0 z-40 h-12 border-b border-[#27272A] bg-[#09090B]">
      <div className="mx-auto flex h-full max-w-[1920px] items-center justify-between gap-2 px-3">
        {/* Left: Wordmark */}
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <LatchLogoMark />
          <span className="font-mono text-sm font-semibold tracking-[0.14em] text-zinc-100">
            LATCH
          </span>
          <span className="hidden border-l border-[#27272A] pl-2 font-mono text-[11px] text-[#71717A] sm:inline">
            v1.0<span className="hidden min-[1420px]:inline"> · MCP JSON-RPC 2.0</span>
          </span>
        </div>

        {/* Center: Live Invariant Strip */}
        <div className="hidden min-w-0 items-center gap-1 2xl:gap-2 xl:flex">
          {/* SESSION TAINT */}
          <div
            className="relative shrink-0"
            onMouseEnter={() => {
              if (taintProvenance !== undefined) setShowTaintDetail(true);
            }}
            onMouseLeave={() => setShowTaintDetail(false)}
          >
            <button
              type="button"
              onClick={() => {
                if (taintProvenance !== undefined) setShowTaintDetail((prev) => !prev);
              }}
              className="flex h-7 items-center gap-1.5 whitespace-nowrap rounded border border-[#27272A] bg-[#111113] px-1.5 text-[10.5px] 2xl:px-2.5 2xl:text-[11px]"
              title={taintProvenance !== undefined ? 'Inspect taint provenance' : 'Session is CLEAN'}
            >
              <span className="font-mono text-[9.5px] uppercase tracking-wider text-[#71717A] 2xl:text-[10px]">
                SESSION TAINT
              </span>
              <span
                className={`font-mono font-semibold ${
                  taintLevel === 'CLEAN' ? 'text-[#10B981]' : 'text-[#F59E0B]'
                }`}
              >
                {taintLevel}
              </span>
            </button>
            {showTaintDetail && taintProvenance !== undefined && (
              <div className="absolute left-0 top-8 z-50 w-80 rounded border border-[#27272A] bg-[#18181B] p-3 text-xs shadow-xl">
                <div className="mb-1.5 flex items-center justify-between border-b border-[#27272A] pb-1.5">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#F59E0B]">
                    Monotonic Taint Provenance
                  </span>
                  <span className="font-mono text-[10px] text-[#71717A]">
                    step #{taintProvenance.stepIndex}
                  </span>
                </div>
                <dl className="space-y-1 font-mono text-[11px] tabular-nums">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#71717A]">sourceId</dt>
                    <dd className="text-zinc-100">{taintProvenance.sourceId}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#71717A]">toolName</dt>
                    <dd className="text-zinc-200">{taintProvenance.toolName}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#71717A]">ingestedAt</dt>
                    <dd className="text-zinc-300">{formatUtcTimestamp(taintProvenance.ingestedAtMs)}</dd>
                  </div>
                  <div className="pt-1">
                    <dt className="text-[#71717A]">contentHash (SHA-256)</dt>
                    <dd className="mt-0.5 break-all rounded border border-[#27272A] bg-[#111113] p-1.5 text-[10px] text-zinc-200">
                      {taintProvenance.contentHash}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>

          {/* INVARIANTS */}
          <div className="flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-[#27272A] bg-[#111113] px-1.5 text-[10.5px] 2xl:px-2.5 2xl:text-[11px]">
            <span className="font-mono text-[9.5px] uppercase tracking-wider text-[#71717A] 2xl:text-[10px]">
              INVARIANTS
            </span>
            <span
              className={`font-mono font-semibold ${
                invariantsValid ? 'text-[#10B981]' : 'text-[#EF4444]'
              }`}
            >
              {invariantsValid ? 'RECONCILED' : 'VIOLATION'}
            </span>
          </div>

          {/* AUDIT CHAIN */}
          <div className="flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-[#27272A] bg-[#111113] px-1.5 text-[10.5px] 2xl:px-2.5 2xl:text-[11px]">
            <span className="font-mono text-[9.5px] uppercase tracking-wider text-[#71717A] 2xl:text-[10px]">
              AUDIT CHAIN
            </span>
            <span
              className={`font-mono font-semibold tabular-nums ${
                auditChainValid ? 'text-[#10B981]' : 'text-[#EF4444]'
              }`}
            >
              {auditChainValid ? `VALID · ${auditCount}` : `BROKEN @ #${String(brokenAtIndex ?? 0)}`}
            </span>
          </div>

          {/* OPERATING USD */}
          <div className="flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-[#27272A] bg-[#111113] px-1.5 text-[10.5px] 2xl:px-2.5 2xl:text-[11px]">
            <span className="font-mono text-[9.5px] uppercase tracking-wider text-[#71717A] 2xl:text-[10px]">
              OPERATING USD
            </span>
            <span className="font-mono font-semibold tabular-nums text-zinc-100">
              {formatUsdCents(operatingBalanceCents)}
            </span>
          </div>
        </div>

        {/* Right: Controls */}
        <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          <button
            type="button"
            onClick={() => void handleCopyRoot()}
            title={`Copy full Audit Root SHA-256: ${rootHash}`}
            className="hidden h-7 items-center gap-1.5 whitespace-nowrap rounded border border-[#27272A] bg-[#111113] px-2 font-mono text-[11px] tabular-nums text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-100 md:inline-flex"
          >
            <span className="text-[10px] uppercase text-[#71717A]">ROOT</span>
            <span className={copiedHash ? 'text-[#10B981]' : 'text-zinc-200'}>
              {copiedHash ? 'Copied' : truncateHash(rootHash, 12)}
            </span>
          </button>

          <button
            type="button"
            onClick={onTogglePolicy}
            className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded border px-2 text-xs font-medium transition-colors ${
              policyOpen
                ? 'border-zinc-400 bg-[#18181B] text-zinc-100'
                : 'border-[#27272A] bg-[#111113] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
            }`}
          >
            <span>Policy</span>
            {hasCustomPolicy && (
              <span className="rounded border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-1 py-0.2 font-mono text-[9px] font-semibold text-[#F59E0B]">
                MOD
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onExportEvidence}
            className="inline-flex h-7 items-center whitespace-nowrap rounded border border-[#27272A] bg-[#111113] px-2 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-100"
          >
            Export Evidence
          </button>

          <button
            type="button"
            onClick={onReset}
            title="Reset active governor (Shortcut: R)"
            className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded border border-[#27272A] bg-[#18181B] px-2 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white"
          >
            <span>Reset</span>
            <kbd className="rounded border border-[#27272A] bg-[#09090B] px-1 font-mono text-[10px] text-[#71717A]">
              R
            </kbd>
          </button>
        </div>
      </div>
    </header>
  );
}
