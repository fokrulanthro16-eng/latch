'use client';

import { useState } from 'react';
import { canonicalize } from '../../core/crypto';
import { hashToolSchema, SchemaPinRegistry } from '../../core/schemaPin';
import { TOOL_SCHEMAS } from '../../core/toolCatalog';
import { CopyButton } from './Badges';

const HARD_GUARANTEES = [
  'Money is represented as safe integer USD cents. Arithmetic rejects unsafe inputs and overflow.',
  'Mutations are simulated on a deep clone and committed only after ledger reconciliation passes.',
  'A BLOCK or FREEZE verdict leaves the live ledger state hash bit-identical.',
  'External ingest monotonically taints a session. High-risk mutations freeze unless a valid issued approval token matches the action and schema.',
  'Tool schema drift blocks invocation immediately, including drift detected during tools/list discovery.',
  'Audit entries bind canonical payloads and prior SHA-256 hashes. Verification detects changed entries, links, order, and interior deletion.',
  'Repeating identical inputs with the same clock, ID generator, and initial state yields identical deterministic hashes.',
];

const EXPLICIT_NON_GOALS = [
  'Does not authenticate agents, operators, MCP servers, or HTTP callers.',
  'Does not persist ledger, session, approval, rollback, or audit state across process restarts.',
  'Does not determine whether vendor or invoice text content is truthful.',
  'Does not provide external banking settlement, legal approval, KMS key management, or distributed consensus.',
  'A valid chain alone cannot prove completeness against tail truncation without retaining an external root hash.',
];

const POLICY_RATIONALE = [
  { name: 'maxSingleTxCents', value: '$5,000.00 (500,000c)', rationale: 'Requires approval for large individual movements while allowing routine low-value transfers.' },
  { name: 'maxSessionCumulativeCents', value: '$10,000.00 (1,000,000c)', rationale: 'Limits splitting a larger movement across multiple smaller calls in one session.' },
  { name: 'maxAffectedRows', value: '10 rows', rationale: 'Escalates broad batch mutations to an operator instead of allowing unbounded row changes.' },
  { name: 'freezeOnBankChange', value: 'true', rationale: 'Destination-account changes can redirect funds and always require explicit operator approval.' },
];

const VERIFY_COMMANDS = [
  { label: 'Typecheck', cmd: 'npm run typecheck' },
  { label: 'Test Suite (130+ deterministic & fuzz tests)', cmd: 'npm test' },
  { label: 'CLI Scenario Verification + Audit Export', cmd: 'npm run verify' },
  { label: 'Offline Audit Chain Verifier', cmd: 'npm run verify-log -- .latch/audit-sample.ndjson' },
  { label: 'Production Build', cmd: 'npm run build' },
];

export function RegistryThreatTab() {
  const [expandedTool, setExpandedTool] = useState<string | null>(TOOL_SCHEMAS[0]?.name ?? null);
  const registry = new SchemaPinRegistry(TOOL_SCHEMAS);
  const pinnedMap = registry.getPinnedHashes();

  return (
    <div className="space-y-3">
      {/* Pinned Schema Registry Table */}
      <section className="rounded border border-[#27272A] bg-[#111113]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#27272A] px-3 py-2">
          <div>
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
              SchemaPinRegistry · Canonical Tool Pins
            </h2>
            <p className="text-[11px] text-[#71717A]">
              Live SHA-256 digests computed over canonicalized name, version, description, inputSchema, and riskTier.
            </p>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-[#10B981]">
            {TOOL_SCHEMAS.length} PINNED TOOLS
          </span>
        </div>

        <div className="divide-y divide-[#27272A]">
          {TOOL_SCHEMAS.map((schema) => {
            const hash = pinnedMap[schema.name] ?? hashToolSchema(schema);
            const isExpanded = expandedTool === schema.name;
            const canonicalDefinition = canonicalize(schema);
            const tierTone =
              schema.riskTier === 'HIGH_RISK_MUTATION'
                ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]'
                : schema.riskTier === 'UNTRUSTED_INGEST'
                  ? 'border-[#F59E0B]/30 bg-[#18181B] text-zinc-200'
                  : 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]';

            return (
              <div key={schema.name} className="px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-xs font-semibold text-zinc-100">
                      {schema.name}
                    </span>
                    <span className="font-mono text-[11px] text-[#71717A]">v{schema.version}</span>
                    <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${tierTone}`}>
                      {schema.riskTier}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <code className="break-all rounded border border-[#27272A] bg-[#09090B] px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-200">
                      {hash}
                    </code>
                    <CopyButton value={hash} />
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTool((prev) => (prev === schema.name ? null : schema.name))
                      }
                      className="rounded border border-[#27272A] bg-[#18181B] px-2 py-0.5 font-mono text-[11px] text-zinc-300 hover:border-zinc-500"
                    >
                      {isExpanded ? 'Hide JSON' : 'Inspect JSON'}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-2.5 grid grid-cols-1 gap-2 lg:grid-cols-2">
                    <div>
                      <div className="mb-1 font-mono text-[10px] uppercase text-[#71717A]">
                        Formatted Schema
                      </div>
                      <pre className="overflow-x-auto rounded border border-[#27272A] bg-[#09090B] p-2.5 font-mono text-[11px] text-zinc-300">
                        {JSON.stringify(schema, null, 2)}
                      </pre>
                    </div>
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <span className="font-mono text-[10px] uppercase text-[#71717A]">
                          Canonical Hash Input
                        </span>
                        <CopyButton value={canonicalDefinition} label="Copy Canonical" />
                      </div>
                      <pre className="break-all whitespace-pre-wrap rounded border border-[#27272A] bg-[#09090B] p-2.5 font-mono text-[11px] text-zinc-300">
                        {canonicalDefinition}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Threat Model Boundaries: Guarantees vs Non-Goals */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <section className="rounded border border-[#27272A] bg-[#111113] p-3">
          <h3 className="border-b border-[#27272A] pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#10B981]">
            Hard Deterministic Guarantees
          </h3>
          <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-zinc-300">
            {HARD_GUARANTEES.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#10B981]" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded border border-[#27272A] bg-[#111113] p-3">
          <h3 className="border-b border-[#27272A] pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#F59E0B]">
            Explicit Non-Goals &amp; Trust Boundaries
          </h3>
          <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-zinc-300">
            {EXPLICIT_NON_GOALS.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F59E0B]" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Policy Default Rationale & CLI Verification Commands */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <section className="rounded border border-[#27272A] bg-[#111113] lg:col-span-7">
          <div className="border-b border-[#27272A] px-3 py-2">
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Policy Default Rationale
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#27272A] bg-[#09090B] font-mono text-[10px] uppercase text-[#71717A]">
                  <th className="px-3 py-1.5 font-medium">Parameter</th>
                  <th className="px-2 py-1.5 font-medium">Default</th>
                  <th className="px-3 py-1.5 font-medium">Rationale</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {POLICY_RATIONALE.map((row) => (
                  <tr key={row.name}>
                    <td className="px-3 py-2 font-mono text-[11px] text-zinc-100">{row.name}</td>
                    <td className="whitespace-nowrap px-2 py-2 font-mono text-[11px] tabular-nums text-zinc-300">
                      {row.value}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-zinc-400">{row.rationale}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded border border-[#27272A] bg-[#111113] p-3 lg:col-span-5">
          <h3 className="border-b border-[#27272A] pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
            Reproducible Verification Commands
          </h3>
          <div className="mt-2.5 space-y-2">
            {VERIFY_COMMANDS.map((item) => (
              <div
                key={item.cmd}
                className="flex items-center justify-between gap-2 rounded border border-[#27272A] bg-[#09090B] px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <div className="text-[11px] text-[#71717A]">{item.label}</div>
                  <code className="block truncate font-mono text-xs text-zinc-100">{item.cmd}</code>
                </div>
                <CopyButton value={item.cmd} />
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
