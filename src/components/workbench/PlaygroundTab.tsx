'use client';

import { useEffect, useState } from 'react';
import { CopyButton } from './Badges';
import { createWorkbenchRuntime, PLAYGROUND_PRESETS } from './engine';
import type { WorkbenchRuntime } from './engine';
import { buildSingleLineCurl } from './format';

export function PlaygroundTab() {
  const [mode, setMode] = useState<'browser' | 'http'>('browser');
  const [browserRuntime, setBrowserRuntime] = useState<WorkbenchRuntime>(() =>
    createWorkbenchRuntime(),
  );
  const [activePresetId, setActivePresetId] = useState<string>(PLAYGROUND_PRESETS[2]?.id ?? 'call-valid-wire');
  const [requestText, setRequestText] = useState<string>(() =>
    JSON.stringify(PLAYGROUND_PRESETS[2]?.payload ?? {}, null, 2),
  );
  const [responseState, setResponseState] = useState<{
    statusLabel: string;
    ok: boolean;
    latencyMs: number;
    body: unknown;
  } | null>(null);
  const [getMcpState, setGetMcpState] = useState<{
    status: number;
    latencyMs: number;
    body: unknown;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [origin, setOrigin] = useState('http://localhost:3000');

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  function selectPreset(presetId: string) {
    const preset = PLAYGROUND_PRESETS.find((p) => p.id === presetId);
    if (preset === undefined) return;
    setActivePresetId(preset.id);
    setRequestText(JSON.stringify(preset.payload, null, 2));
    setParseError(null);
  }

  function formatRequestJson() {
    try {
      const parsed = JSON.parse(requestText) as unknown;
      setRequestText(JSON.stringify(parsed, null, 2));
      setParseError(null);
    } catch (error) {
      setParseError(error instanceof Error ? error.message : 'Invalid JSON');
    }
  }

  async function handleSendFrame() {
    let parsed: unknown;
    try {
      parsed = JSON.parse(requestText) as unknown;
      setParseError(null);
    } catch (error) {
      setParseError(error instanceof Error ? error.message : 'Invalid JSON payload');
      return;
    }

    if (mode === 'browser') {
      const t0 = performance.now();
      const response = browserRuntime.interceptor.handle(parsed);
      const latencyMs = Math.max(0.01, performance.now() - t0);
      setResponseState({
        statusLabel: 'IN-BROWSER CORE',
        ok: response.error === undefined,
        latencyMs,
        body: response,
      });
      return;
    }

    setSending(true);
    const t0 = performance.now();
    try {
      const res = await fetch('/api/v1/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const body = (await res.json()) as unknown;
      const hasRpcError =
        body !== null &&
        typeof body === 'object' &&
        'error' in body &&
        (body as { error?: unknown }).error !== undefined;
      setResponseState({
        statusLabel: `HTTP ${res.status}`,
        ok: res.ok && !hasRpcError,
        latencyMs: performance.now() - t0,
        body,
      });
    } catch (error) {
      setResponseState({
        statusLabel: 'NETWORK ERROR',
        ok: false,
        latencyMs: performance.now() - t0,
        body: { error: error instanceof Error ? error.message : 'Request failed' },
      });
    } finally {
      setSending(false);
    }
  }

  async function handleInspectServerGet() {
    setSending(true);
    const t0 = performance.now();
    try {
      const res = await fetch('/api/v1/mcp');
      const body = (await res.json()) as unknown;
      setGetMcpState({
        status: res.status,
        latencyMs: performance.now() - t0,
        body,
      });
    } catch (error) {
      setGetMcpState({
        status: 0,
        latencyMs: performance.now() - t0,
        body: { error: error instanceof Error ? error.message : 'Request failed' },
      });
    } finally {
      setSending(false);
    }
  }

  async function handleResetTarget() {
    if (mode === 'browser') {
      setBrowserRuntime(createWorkbenchRuntime());
      setResponseState(null);
      return;
    }
    setSending(true);
    const t0 = performance.now();
    try {
      const res = await fetch('/api/v1/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'tools/list', reset: true }),
      });
      const body = (await res.json()) as unknown;
      setResponseState({
        statusLabel: `HTTP ${res.status} (SERVER RESET)`,
        ok: res.ok,
        latencyMs: performance.now() - t0,
        body,
      });
    } finally {
      setSending(false);
    }
  }

  const curlCommand = buildSingleLineCurl(origin, requestText);

  return (
    <div className="space-y-3">
      {/* Mode Bar & Server Inspection */}
      <section className="rounded border border-[#27272A] bg-[#111113] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Execution Target
            </span>
            <div className="inline-flex rounded border border-[#27272A] bg-[#09090B] p-0.5">
              <button
                type="button"
                onClick={() => setMode('browser')}
                className={`rounded-sm px-2.5 py-1 font-mono text-xs transition-colors ${
                  mode === 'browser'
                    ? 'bg-[#18181B] font-semibold text-zinc-100'
                    : 'text-[#71717A] hover:text-zinc-200'
                }`}
              >
                In-Browser Core
              </button>
              <button
                type="button"
                onClick={() => setMode('http')}
                className={`rounded-sm px-2.5 py-1 font-mono text-xs transition-colors ${
                  mode === 'http'
                    ? 'bg-[#18181B] font-semibold text-zinc-100'
                    : 'text-[#71717A] hover:text-zinc-200'
                }`}
              >
                Live HTTP (POST /api/v1/mcp)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleInspectServerGet()}
              className="h-7 rounded border border-[#27272A] bg-[#18181B] px-2.5 font-mono text-xs text-zinc-200 hover:border-zinc-500"
            >
              GET /api/v1/mcp
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleResetTarget()}
              className="h-7 rounded border border-[#27272A] bg-[#18181B] px-2.5 font-mono text-xs text-zinc-200 hover:border-zinc-500"
            >
              {mode === 'browser' ? 'Reset Playground Core' : 'Reset Server State'}
            </button>
          </div>
        </div>

        {/* 6 Presets */}
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {PLAYGROUND_PRESETS.map((preset) => {
            const active = preset.id === activePresetId;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectPreset(preset.id)}
                className={`rounded border px-2.5 py-2 text-left transition-colors ${
                  active
                    ? 'border-zinc-400 bg-[#18181B]'
                    : 'border-[#27272A] bg-[#09090B] hover:border-zinc-600'
                }`}
              >
                <div className="font-mono text-xs font-semibold text-zinc-100">{preset.title}</div>
                <div className="mt-0.5 text-[11px] text-[#71717A]">{preset.subtitle}</div>
              </button>
            );
          })}
        </div>

        {getMcpState !== null && (
          <div className="mt-3 rounded border border-[#27272A] bg-[#09090B] p-2.5">
            <div className="mb-1.5 flex items-center justify-between font-mono text-[11px]">
              <span className="text-zinc-200">
                GET /api/v1/mcp · HTTP{' '}
                <span className={getMcpState.status === 200 ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                  {getMcpState.status}
                </span>
              </span>
              <span className="tabular-nums text-[#71717A]">
                {getMcpState.latencyMs.toFixed(2)} ms
              </span>
            </div>
            <pre className="max-h-48 overflow-auto font-mono text-[11px] text-zinc-300">
              {JSON.stringify(getMcpState.body, null, 2)}
            </pre>
          </div>
        )}
      </section>

      {/* Split Editor & Response */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <section className="flex min-w-0 flex-col rounded border border-[#27272A] bg-[#111113] lg:col-span-6">
          <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-2">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
              JSON-RPC 2.0 Request
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={formatRequestJson}
                className="h-7 rounded border border-[#27272A] bg-[#18181B] px-2.5 font-mono text-xs text-zinc-300 hover:border-zinc-500"
              >
                Format JSON
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleSendFrame()}
                className="h-7 rounded border border-zinc-300 bg-zinc-100 px-3 font-mono text-xs font-semibold text-[#09090B] hover:bg-white disabled:opacity-60"
              >
                {sending ? 'Sending...' : 'Send Frame'}
              </button>
            </div>
          </div>

          <textarea
            value={requestText}
            onChange={(e) => setRequestText(e.target.value)}
            spellCheck={false}
            rows={18}
            className="w-full flex-1 resize-y bg-[#09090B] p-3 font-mono text-xs leading-relaxed text-zinc-100 outline-none"
          />
          {parseError !== null && (
            <div className="border-t border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-1.5 font-mono text-xs text-[#EF4444]">
              {parseError}
            </div>
          )}
        </section>

        <section className="flex min-w-0 flex-col rounded border border-[#27272A] bg-[#111113] lg:col-span-6">
          <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-2">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
              JSON-RPC 2.0 Response
            </span>
            {responseState !== null && (
              <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                <span
                  className={`rounded border px-1.5 py-0.5 font-semibold ${
                    responseState.ok
                      ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]'
                      : 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]'
                  }`}
                >
                  {responseState.statusLabel}
                </span>
                <span className="text-[#71717A]">{responseState.latencyMs.toFixed(2)} ms</span>
              </div>
            )}
          </div>

          {responseState === null ? (
            <div className="flex flex-1 items-center justify-center p-6 font-mono text-xs text-[#71717A]">
              Select a preset or edit the JSON-RPC 2.0 payload and click Send Frame.
            </div>
          ) : (
            <pre className="max-h-[440px] flex-1 overflow-auto bg-[#09090B] p-3 font-mono text-xs leading-relaxed text-zinc-200">
              {JSON.stringify(responseState.body, null, 2)}
            </pre>
          )}
        </section>
      </div>

      {/* Bottom Auto-Synced Single-Line curl Bar */}
      <section className="rounded border border-[#27272A] bg-[#111113] p-3">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
            Synced Terminal cURL Command
          </span>
          <CopyButton value={curlCommand} label="Copy curl" />
        </div>
        <div className="overflow-x-auto rounded border border-[#27272A] bg-[#09090B] px-3 py-2 font-mono text-[11px] text-zinc-300">
          <code className="whitespace-nowrap">{curlCommand}</code>
        </div>
      </section>
    </div>
  );
}
