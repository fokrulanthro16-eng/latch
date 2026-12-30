'use client';

import { useEffect, useState } from 'react';
import type { Verdict } from '../../core/types';
import type { GateStageStatus } from './types';

export function LatchLogoMark() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-zinc-100"
    >
      <rect x="2" y="7" width="12" height="7" rx="1" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5 7V4.75a3 3 0 0 1 6 0V7" stroke="currentColor" strokeWidth="1.4" />
      <line x1="8" y1="9.5" x2="8" y2="11.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
    </svg>
  );
}

export function VerdictBadge({ verdict, size = 'sm' }: { verdict: Verdict | 'QUEUED'; size?: 'xs' | 'sm' | 'md' }) {
  const styles: Record<Verdict | 'QUEUED', string> = {
    ALLOW: 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]',
    FREEZE: 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]',
    BLOCK: 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]',
    QUEUED: 'border-[#27272A] bg-[#18181B] text-[#71717A]',
  };
  const sizing =
    size === 'md'
      ? 'px-2 py-0.5 text-xs font-semibold tracking-wider'
      : size === 'xs'
        ? 'px-1.5 py-0.5 text-[10px] font-semibold tracking-wider'
        : 'px-1.5 py-0.5 text-[11px] font-semibold tracking-wider';

  return (
    <span className={`inline-flex items-center rounded border font-mono tabular-nums leading-none ${sizing} ${styles[verdict]}`}>
      {verdict}
    </span>
  );
}

export function StageStatusBadge({ status }: { status: GateStageStatus }) {
  const styles: Record<GateStageStatus, string> = {
    PASS: 'text-[#10B981] border-[#10B981]/30 bg-[#10B981]/10',
    FREEZE: 'text-[#F59E0B] border-[#F59E0B]/30 bg-[#F59E0B]/10',
    BLOCK: 'text-[#EF4444] border-[#EF4444]/30 bg-[#EF4444]/10',
    HALTED: 'text-[#71717A] border-[#27272A] bg-[#18181B]',
    SKIPPED: 'text-[#71717A] border-[#27272A] bg-[#18181B]',
  };
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none ${styles[status]}`}>
      {status}
    </span>
  );
}

export function CopyButton({
  value,
  label,
  className = '',
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1400);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      title={`Copy ${value}`}
      className={`inline-flex items-center gap-1 rounded border border-[#27272A] bg-[#18181B] px-2 py-0.5 font-mono text-[11px] text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-100 ${className}`}
    >
      <span>{copied ? 'Copied' : (label ?? 'Copy')}</span>
    </button>
  );
}
