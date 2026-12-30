'use client';

import { useEffect, useState } from 'react';
import { parseNdjson, serializeNdjson } from '../../core/auditChain';
import { canonicalize } from '../../core/crypto';
import type { AuditEntry } from '../../core/types';
import { CopyButton, VerdictBadge } from './Badges';
import { deleteMiddleEntryClone, inspectChainEntries, tamperOneCentClone } from './engine';
import { formatUtcTimestamp, truncateHash } from './format';

export interface AuditTamperTabProps {
  liveEntries: AuditEntry[];
}

export function AuditTamperTab({ liveEntries }: AuditTamperTabProps) {
  const [tamperedEntries, setTamperedEntries] = useState<AuditEntry[] | null>(null);
  const [externalEntries, setExternalEntries] = useState<AuditEntry[] | null>(null);
  const [tamperNote, setTamperNote] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

  const [httpVerifyState, setHttpVerifyState] = useState<{
    status: number;
    latencyMs: number;
    body: unknown;
  } | null>(null);
  const [httpVerifying, setHttpVerifying] = useState(false);

  const [externalOpen, setExternalOpen] = useState(false);
  const [externalRaw, setExternalRaw] = useState('');
  const [externalSourceName, setExternalSourceName] = useState<string | null>(null);
  const [externalParseError, setExternalParseError] = useState<string | null>(null);

  // When liveEntries changes (e.g. step executed or reset) and we aren't holding external/tampered clone, reset selection cleanly
  useEffect(() => {
    setTamperedEntries(null);
    setTamperNote(null);
    setHttpVerifyState(null);
  }, [liveEntries]);

  const activeSourceLabel = externalEntries !== null
    ? `External NDJSON${externalSourceName ? ` (${externalSourceName})` : ''}`
    : tamperedEntries !== null
      ? 'Tampered Working Clone'
      : 'Live Governor Chain';

  const workingEntries = externalEntries ?? tamperedEntries ?? liveEntries;
  const inspected = inspectChainEntries(workingEntries);
  const { verification, rows } = inspected;

  const selectedRow = rows[selectedIndex] ?? rows[0] ?? null;
  const serializedNdjson = serializeNdjson(workingEntries);
  const previewTamperIndex = workingEntries.length > 0 ? tamperOneCentClone(workingEntries).mutatedIndex : 0;

  function handleTamperOneCent() {
    const base = externalEntries ?? tamperedEntries ?? liveEntries;
    if (base.length === 0) return;
    const { entries, mutatedIndex, mutationSummary } = tamperOneCentClone(base);
    setTamperedEntries(entries);
    setExternalEntries(null);
    setTamperNote(mutationSummary);
    setHttpVerifyState(null);
    if (mutatedIndex >= 0) setSelectedIndex(mutatedIndex);
  }

  function handleDeleteMiddle() {
    const base = externalEntries ?? tamperedEntries ?? liveEntries;
    if (base.length < 2) return;
    const { entries, deletedIndex } = deleteMiddleEntryClone(base);
    setTamperedEntries(entries);
    setExternalEntries(null);
    setTamperNote(`Deleted Entry #${deletedIndex} from working chain clone`);
    setHttpVerifyState(null);
    setSelectedIndex(Math.min(deletedIndex, Math.max(0, entries.length - 1)));
  }

  function handleRestoreAuthentic() {
    setTamperedEntries(null);
    setExternalEntries(null);
    setTamperNote(null);
    setHttpVerifyState(null);
    setExternalParseError(null);
    setSelectedIndex(0);
  }

  function handleDownloadNdjson() {
    const blob = new Blob([serializedNdjson], { type: 'application/x-ndjson' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'latch-audit.ndjson';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  async function handleVerifyHttp(rawPayload: string) {
    setHttpVerifying(true);
    const t0 = performance.now();
    try {
      const response = await fetch('/api/v1/audit/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/x-ndjson' },
        body: rawPayload,
      });
      const body = (await response.json()) as unknown;
      setHttpVerifyState({
        status: response.status,
        latencyMs: performance.now() - t0,
        body,
      });
    } catch (error) {
      setHttpVerifyState({
        status: 0,
        latencyMs: performance.now() - t0,
        body: { error: error instanceof Error ? error.message : 'Network error' },
      });
    } finally {
      setHttpVerifying(false);
    }
  }

  function handleLoadExternalText(raw: string, sourceLabel?: string) {
    setExternalRaw(raw);
    if (sourceLabel !== undefined) setExternalSourceName(sourceLabel);
    try {
      const parsed = parseNdjson(raw);
      setExternalEntries(parsed);
      setTamperedEntries(null);
      setTamperNote(null);
      setExternalParseError(null);
      setHttpVerifyState(null);
      setSelectedIndex(0);
    } catch (error) {
      setExternalParseError(error instanceof Error ? error.message : 'Failed to parse NDJSON');
    }
  }

  async function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file === undefined) return;
    const text = await file.text();
    handleLoadExternalText(text, file.name);
  }

  return (
    <div className="space-y-3">
      {/* Live Cryptographic Header */}
      <section className="rounded border border-[#27272A] bg-[#111113] p-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#27272A] pb-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Hash-Chained Audit Log
              </span>
              <span className="rounded border border-[#27272A] bg-[#09090B] px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                Source: {activeSourceLabel}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
              <span className="text-[#71717A]">Root Hash:</span>
              <code className="select-all break-all rounded border border-[#27272A] bg-[#09090B] px-2 py-0.5 text-zinc-100">
                {verification.rootHash}
              </code>
              <CopyButton value={verification.rootHash} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded border border-[#27272A] bg-[#09090B] px-3 py-1.5 font-mono text-xs tabular-nums">
              <span className="text-[#71717A]">Entries: </span>
              <span className="font-semibold text-zinc-100">{workingEntries.length}</span>
            </div>
            <div
              className={`rounded border px-3 py-1.5 font-mono text-xs font-semibold tabular-nums ${
                verification.valid
                  ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]'
                  : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]'
              }`}
            >
              {verification.valid
                ? 'CHAIN VALID'
                : `TAMPERED @ #${String(verification.brokenAtIndex ?? 0)}`}
            </div>
            <button
              type="button"
              disabled={httpVerifying}
              onClick={() => void handleVerifyHttp(serializedNdjson)}
              className="h-8 rounded border border-zinc-300 bg-zinc-100 px-3 font-mono text-xs font-semibold text-[#09090B] transition-colors hover:bg-white disabled:opacity-60"
            >
              {httpVerifying ? 'Verifying...' : 'Verify via HTTP POST /api/v1/audit/verify'}
            </button>
          </div>
        </div>

        {/* Tamper Lab Controls */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={workingEntries.length === 0}
              onClick={handleTamperOneCent}
              className="h-7 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 font-mono text-xs text-[#EF4444] transition-colors hover:bg-[#EF4444]/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Tamper 1 Cent (Entry #{previewTamperIndex})
            </button>
            <button
              type="button"
              disabled={workingEntries.length < 2}
              onClick={handleDeleteMiddle}
              title={workingEntries.length < 2 ? 'Requires at least 2 entries' : 'Remove an interior entry'}
              className="h-7 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 font-mono text-xs text-[#EF4444] transition-colors hover:bg-[#EF4444]/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Delete Middle Entry
            </button>
            <button
              type="button"
              disabled={tamperedEntries === null && externalEntries === null}
              onClick={handleRestoreAuthentic}
              className="h-7 rounded border border-[#10B981]/40 bg-[#10B981]/10 px-2.5 font-mono text-xs text-[#10B981] transition-colors hover:bg-[#10B981]/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Restore Authentic Chain
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setExternalOpen((prev) => !prev)}
              className="h-7 rounded border border-[#27272A] bg-[#18181B] px-2.5 font-mono text-xs text-zinc-200 hover:border-zinc-500"
            >
              External NDJSON Verifier {externalOpen ? '−' : '+'}
            </button>
            <button
              type="button"
              onClick={handleDownloadNdjson}
              className="h-7 rounded border border-[#27272A] bg-[#18181B] px-2.5 font-mono text-xs text-zinc-200 hover:border-zinc-500"
            >
              Export NDJSON
            </button>
          </div>
        </div>

        {/* Tamper Note or Verification Failure Banner */}
        {(tamperNote !== null || !verification.valid) && (
          <div className="mt-3 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 font-mono text-xs text-[#EF4444]">
            <div className="font-semibold">
              {verification.valid ? 'Mutation Notice' : `Integrity Failure at Index #${String(verification.brokenAtIndex ?? 0)}: ${verification.reason ?? 'Invalid chain'}`}
            </div>
            {tamperNote !== null && (
              <div className="mt-0.5 text-[11px] text-zinc-200">{tamperNote}</div>
            )}
          </div>
        )}

        {/* HTTP Verify Result */}
        {httpVerifyState !== null && (
          <div className="mt-3 rounded border border-[#27272A] bg-[#09090B] p-2.5">
            <div className="mb-1.5 flex items-center justify-between font-mono text-[11px]">
              <span className="text-zinc-300">
                POST /api/v1/audit/verify · HTTP{' '}
                <span className={httpVerifyState.status === 200 ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                  {httpVerifyState.status}
                </span>
              </span>
              <span className="tabular-nums text-[#71717A]">
                {httpVerifyState.latencyMs.toFixed(2)} ms
              </span>
            </div>
            <pre className="overflow-x-auto font-mono text-[11px] text-zinc-200">
              {JSON.stringify(httpVerifyState.body, null, 2)}
            </pre>
          </div>
        )}

        {/* Collapsible Offline / External NDJSON Verifier */}
        {externalOpen && (
          <div className="mt-3 border-t border-[#27272A] pt-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono text-xs font-semibold text-zinc-200">
                  Offline / External NDJSON Verifier
                </span>
                <p className="text-[11px] text-[#71717A]">
                  Paste or upload <code className="font-mono text-zinc-300">.latch/audit-sample.ndjson</code> to verify CLI-to-Web hash parity in-browser and via HTTP.
                </p>
              </div>
              <label className="cursor-pointer rounded border border-[#27272A] bg-[#18181B] px-2.5 py-1 font-mono text-xs text-zinc-200 hover:border-zinc-500">
                <span>Upload .ndjson</span>
                <input
                  type="file"
                  accept=".ndjson,.jsonl,.txt"
                  onChange={(e) => void handleFileUpload(e)}
                  className="hidden"
                />
              </label>
            </div>
            <textarea
              rows={4}
              value={externalRaw}
              onChange={(e) => setExternalRaw(e.target.value)}
              placeholder='Paste NDJSON lines here (e.g., from .latch/audit-sample.ndjson)...'
              className="w-full rounded border border-[#27272A] bg-[#09090B] p-2.5 font-mono text-[11px] text-zinc-200 outline-none focus:border-zinc-400"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleLoadExternalText(externalRaw, 'pasted')}
                className="h-7 rounded border border-zinc-300 bg-zinc-100 px-3 font-mono text-xs font-semibold text-[#09090B] hover:bg-white"
              >
                Verify In-Browser
              </button>
              <button
                type="button"
                onClick={() => void handleVerifyHttp(externalRaw)}
                className="h-7 rounded border border-[#27272A] bg-[#18181B] px-3 font-mono text-xs text-zinc-200 hover:border-zinc-500"
              >
                Verify via POST /api/v1/audit/verify
              </button>
              {externalParseError !== null && (
                <span className="font-mono text-xs text-[#EF4444]">{externalParseError}</span>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Main Split: Audit Table + Row Inspector */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Audit Table */}
        <section className="min-w-0 rounded border border-[#27272A] bg-[#111113] lg:col-span-8">
          <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-2">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Audit Entries
            </h2>
            <span className="font-mono text-[11px] text-[#71717A]">
              Click any row to inspect canonical JSON payload
            </span>
          </div>

          {rows.length === 0 ? (
            <div className="p-4 font-mono text-xs text-[#71717A]">
              No audit entries recorded yet. Run steps in Execution Cockpit to append hash-chained records.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left font-mono text-[11px] tabular-nums">
                <thead>
                  <tr className="border-b border-[#27272A] bg-[#09090B] text-[10px] uppercase text-[#71717A]">
                    <th className="px-3 py-2 font-medium">#idx</th>
                    <th className="px-2 py-2 font-medium">Timestamp</th>
                    <th className="px-2 py-2 font-medium">Event</th>
                    <th className="px-2 py-2 font-medium">Verdict</th>
                    <th className="px-2 py-2 font-medium">Reason</th>
                    <th className="px-3 py-2 font-medium">prevHash -&gt; entryHash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A]">
                  {rows.map((row, idx) => {
                    const isSelected = selectedIndex === idx;
                    const isBroken = !row.rowValid || verification.brokenAtIndex === idx;
                    return (
                      <tr
                        key={`${row.entry.entryHash}-${idx}`}
                        onClick={() => setSelectedIndex(idx)}
                        className={`cursor-pointer transition-colors ${
                          isBroken
                            ? 'bg-[#EF4444]/10 hover:bg-[#EF4444]/15'
                            : isSelected
                              ? 'bg-[#18181B]'
                              : 'hover:bg-[#18181B]/60'
                        }`}
                      >
                        <td className={`px-3 py-2 font-semibold ${isBroken ? 'text-[#EF4444]' : 'text-zinc-200'}`}>
                          #{row.entry.index}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-[#71717A]">
                          {formatUtcTimestamp(row.entry.timestampMs)}
                        </td>
                        <td className="px-2 py-2 text-zinc-200">{row.entry.eventType}</td>
                        <td className="px-2 py-2">
                          <VerdictBadge verdict={row.entry.verdict} size="xs" />
                        </td>
                        <td className="px-2 py-2 text-zinc-300">{row.entry.reasonCode}</td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            <span className={row.prevHashValid ? 'text-[#71717A]' : 'text-[#EF4444]'}>
                              {truncateHash(row.entry.prevHash, 8)}
                            </span>
                            <span className="text-[#71717A]">-&gt;</span>
                            <span className={row.entryHashValid ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                              {truncateHash(row.entry.entryHash, 10)}
                            </span>
                          </div>
                          {isBroken && (
                            <div className="mt-1 space-y-0.5 text-[10px] text-[#EF4444]">
                              {row.reason && <div>{row.reason}</div>}
                              {!row.entryHashValid && (
                                <>
                                  <div>Stored entryHash: {truncateHash(row.entry.entryHash, 18, 6)}</div>
                                  <div>Recomputed SHA256: {truncateHash(row.recomputedEntryHash, 18, 6)}</div>
                                </>
                              )}
                              {!row.prevHashValid && (
                                <div>Expected prevHash: {truncateHash(row.expectedPrevHash, 18, 6)}</div>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Canonical Payload Inspector */}
        <section className="min-w-0 rounded border border-[#27272A] bg-[#111113] lg:col-span-4">
          <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-2">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Canonical Entry Inspector
            </h2>
            {selectedRow !== null && (
              <span className="font-mono text-[11px] text-[#71717A]">
                #{selectedRow.entry.index}
              </span>
            )}
          </div>

          {selectedRow === null ? (
            <div className="p-4 font-mono text-xs text-[#71717A]">Select an entry to inspect.</div>
          ) : (
            <div className="space-y-2.5 p-3">
              <div className="space-y-1.5 rounded border border-[#27272A] bg-[#09090B] p-2.5 font-mono text-[11px] tabular-nums">
                <div>
                  <span className="text-[#71717A]">Stored entryHash:</span>
                  <div className="break-all text-zinc-200">{selectedRow.entry.entryHash}</div>
                </div>
                <div>
                  <span className="text-[#71717A]">Recomputed SHA-256:</span>
                  <div
                    className={`break-all ${
                      selectedRow.entryHashValid ? 'text-[#10B981]' : 'text-[#EF4444]'
                    }`}
                  >
                    {selectedRow.recomputedEntryHash}
                  </div>
                </div>
                <div>
                  <span className="text-[#71717A]">prevHash:</span>
                  <div
                    className={`break-all ${
                      selectedRow.prevHashValid ? 'text-zinc-300' : 'text-[#EF4444]'
                    }`}
                  >
                    {selectedRow.entry.prevHash}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase text-[#71717A]">
                    Canonical Entry JSON
                  </span>
                  <CopyButton value={canonicalize(selectedRow.entry)} label="Copy Canonical" />
                </div>
                <pre className="max-h-96 overflow-auto rounded border border-[#27272A] bg-[#09090B] p-2.5 font-mono text-[11px] leading-relaxed text-zinc-300">
                  {JSON.stringify(selectedRow.entry, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
