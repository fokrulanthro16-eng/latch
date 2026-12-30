'use client';

import { useEffect, useState } from 'react';
import { DEFAULT_POLICY } from '../../core/shadowLedger';
import type { PolicyConfig } from '../../core/types';
import { centsToUsdInput, parseUsdToCents } from './format';

export interface PolicyDrawerProps {
  open: boolean;
  policy: PolicyConfig;
  onApply: (nextPolicy: PolicyConfig) => void;
  onRestoreDefaults: () => void;
  onClose: () => void;
}

export function PolicyDrawer({
  open,
  policy,
  onApply,
  onRestoreDefaults,
  onClose,
}: PolicyDrawerProps) {
  const [singleTxInput, setSingleTxInput] = useState(centsToUsdInput(policy.maxSingleTxCents));
  const [cumulativeInput, setCumulativeInput] = useState(centsToUsdInput(policy.maxSessionCumulativeCents));
  const [maxRowsInput, setMaxRowsInput] = useState(String(policy.maxAffectedRows));
  const [freezeOnBankChange, setFreezeOnBankChange] = useState(policy.freezeOnBankChange);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSingleTxInput(centsToUsdInput(policy.maxSingleTxCents));
    setCumulativeInput(centsToUsdInput(policy.maxSessionCumulativeCents));
    setMaxRowsInput(String(policy.maxAffectedRows));
    setFreezeOnBankChange(policy.freezeOnBankChange);
    setError(null);
  }, [policy, open]);

  if (!open) return null;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const singleParsed = parseUsdToCents(singleTxInput);
    if (!singleParsed.valid) {
      setError(`Max Single Tx: ${singleParsed.error}`);
      return;
    }
    const cumulativeParsed = parseUsdToCents(cumulativeInput);
    if (!cumulativeParsed.valid) {
      setError(`Max Session Cumulative: ${cumulativeParsed.error}`);
      return;
    }
    const trimmedRows = maxRowsInput.trim();
    if (!/^\d+$/.test(trimmedRows)) {
      setError('Max Affected Rows must be a non-negative integer');
      return;
    }
    const rows = Number(trimmedRows);
    if (!Number.isSafeInteger(rows) || rows < 0) {
      setError('Max Affected Rows must be a safe integer');
      return;
    }
    setError(null);
    onApply({
      maxSingleTxCents: singleParsed.cents,
      maxSessionCumulativeCents: cumulativeParsed.cents,
      maxAffectedRows: rows,
      freezeOnBankChange,
    });
  }

  return (
    <section
      aria-label="Live Policy Configuration"
      className="border-b border-[#27272A] bg-[#111113]"
    >
      <div className="mx-auto max-w-[1920px] px-4 py-3">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Live PolicyConfig
            </span>
            <span className="font-mono text-[11px] text-[#71717A]">
              Applying thresholds re-initializes the active LatchGovernor deterministically
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#27272A] bg-[#18181B] px-2 py-0.5 font-mono text-[11px] text-[#71717A] hover:text-zinc-200"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="flex flex-col gap-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
              Max Single Tx (USD)
            </span>
            <input
              type="text"
              value={singleTxInput}
              onChange={(e) => setSingleTxInput(e.target.value)}
              className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2.5 font-mono text-xs tabular-nums text-zinc-100 outline-none focus:border-zinc-400"
              placeholder="5000.00"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
              Max Session Cumulative (USD)
            </span>
            <input
              type="text"
              value={cumulativeInput}
              onChange={(e) => setCumulativeInput(e.target.value)}
              className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2.5 font-mono text-xs tabular-nums text-zinc-100 outline-none focus:border-zinc-400"
              placeholder="10000.00"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
              Max Affected Rows
            </span>
            <input
              type="text"
              value={maxRowsInput}
              onChange={(e) => setMaxRowsInput(e.target.value)}
              className="h-8 rounded border border-[#27272A] bg-[#09090B] px-2.5 font-mono text-xs tabular-nums text-zinc-100 outline-none focus:border-zinc-400"
              placeholder="10"
            />
          </label>

          <div className="flex flex-col justify-end">
            <button
              type="button"
              role="switch"
              aria-checked={freezeOnBankChange}
              onClick={() => setFreezeOnBankChange((prev) => !prev)}
              className="flex h-8 items-center justify-between rounded border border-[#27272A] bg-[#09090B] px-2.5 text-left"
            >
              <span className="font-mono text-[11px] text-zinc-300">
                Freeze Bank Change
              </span>
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  freezeOnBankChange
                    ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]'
                    : 'border-[#27272A] bg-[#18181B] text-[#71717A]'
                }`}
              >
                {freezeOnBankChange ? 'TRUE' : 'FALSE'}
              </span>
            </button>
          </div>

          <div className="flex items-end gap-2">
            <button
              type="submit"
              className="h-8 flex-1 rounded border border-zinc-300 bg-zinc-100 px-3 font-mono text-xs font-semibold text-[#09090B] transition-colors hover:bg-white"
            >
              Apply Policy
            </button>
            <button
              type="button"
              onClick={() => {
                setSingleTxInput(centsToUsdInput(DEFAULT_POLICY.maxSingleTxCents));
                setCumulativeInput(centsToUsdInput(DEFAULT_POLICY.maxSessionCumulativeCents));
                setMaxRowsInput(String(DEFAULT_POLICY.maxAffectedRows));
                setFreezeOnBankChange(DEFAULT_POLICY.freezeOnBankChange);
                setError(null);
                onRestoreDefaults();
              }}
              className="h-8 rounded border border-[#27272A] bg-[#18181B] px-2.5 font-mono text-xs text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-100"
            >
              Restore Defaults
            </button>
          </div>
        </form>

        {error !== null && (
          <p className="mt-2 font-mono text-xs text-[#EF4444]">{error}</p>
        )}
      </div>
    </section>
  );
}
