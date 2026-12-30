import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseNdjson, verifyChain } from '../src/core/auditChain';
import { runAllScenarios } from '../src/core/scenarios';
import type { AuditEntry } from '../src/core/types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function responseVerdict(responses: Array<{ result?: unknown; error?: { code: number; data?: unknown } }>): string {
  if (responses.some((response) => response.error?.code === -32001)) return 'FREEZE';
  if (responses.some((response) => response.error?.code === -32003)) return 'BLOCK';
  return 'ALLOW';
}

function responseReason(responses: Array<{ error?: { data?: unknown } }>): string {
  for (const response of responses) {
    const data = response.error?.data;
    if (isRecord(data) && typeof data.reasonCode === 'string') return data.reasonCode;
  }
  return 'ALLOWED';
}

function exposureCents(responses: Array<{ result?: unknown; error?: { data?: unknown } }>): number {
  let maximum = 0;
  for (const response of responses) {
    const content = response.error?.data ?? response.result;
    if (!isRecord(content)) continue;
    const structured = isRecord(content.structuredContent) ? content.structuredContent : content;
    const report = isRecord(structured.blastRadius) ? structured.blastRadius : undefined;
    if (report !== undefined && typeof report.singleTxExposureCents === 'number') {
      maximum = Math.max(maximum, report.singleTxExposureCents);
    }
  }
  return maximum;
}

function tamperOneCentAtIndex(entries: AuditEntry[], index: number): AuditEntry[] {
  const cloned = structuredClone(entries);
  const entry = cloned[index];
  if (entry === undefined || !isRecord(entry.payload) || !isRecord(entry.payload.blastRadius)) {
    throw new Error(`Entry ${index} has no blast-radius payload to tamper`);
  }
  const report = entry.payload.blastRadius;
  if (typeof report.singleTxExposureCents !== 'number') throw new Error('Exposure value is missing');
  report.singleTxExposureCents += 1;
  return cloned;
}

async function verifyCommand(): Promise<void> {
  const startedAt = performance.now();
  const scenarios = runAllScenarios();
  let passed = scenarios.length === 3;
  console.log('SCENARIO              VERDICT  REASON                         EXPOSURE_CENTS  INVARIANTS  ROOT_SHA256');
  for (const scenario of scenarios) {
    const verdict = responseVerdict(scenario.responses);
    const reason = responseReason(scenario.responses);
    const exposure = exposureCents(scenario.responses);
    const invariants = scenario.invariantsValid ? 'PASS' : 'FAIL';
    console.log(`${scenario.scenarioId.padEnd(21)} ${verdict.padEnd(8)} ${reason.padEnd(30)} ${String(exposure).padEnd(14)} ${invariants.padEnd(10)} ${scenario.rootHash}`);
    passed = passed && scenario.invariantsValid && /^[0-9a-f]{64}$/.test(scenario.rootHash);
  }

  const sample = scenarios[0]?.auditNdjson;
  if (sample === undefined) throw new Error('Scenario audit sample is missing');
  const directory = resolve(process.cwd(), '.latch');
  const filepath = resolve(directory, 'audit-sample.ndjson');
  await mkdir(directory, { recursive: true });
  await writeFile(filepath, sample, 'utf8');
  const diskEntries = parseNdjson(await readFile(filepath, 'utf8'));
  const diskVerdict = verifyChain(diskEntries);
  passed = passed && diskVerdict.valid;
  console.log(`AUDIT_FILE ${filepath} ENTRIES ${diskVerdict.checkedCount} ROOT ${diskVerdict.rootHash} VALID ${diskVerdict.valid}`);

  const tampered = tamperOneCentAtIndex(diskEntries, 1);
  const tamperVerdict = verifyChain(tampered);
  const tamperPassed = !tamperVerdict.valid && tamperVerdict.brokenAtIndex === 1;
  passed = passed && tamperPassed;
  console.log(`TAMPER_TEST changed=1-cent brokenAtIndex=${String(tamperVerdict.brokenAtIndex)} PASS=${tamperPassed}`);
  console.log(`VERIFY ${passed ? 'PASS' : 'FAIL'} elapsed_ms=${(performance.now() - startedAt).toFixed(2)}`);
  if (!passed) process.exitCode = 1;
}

async function verifyLogCommand(filepathArgument: string | undefined): Promise<void> {
  if (filepathArgument === undefined) throw new Error('verify-log requires a filepath');
  const filepath = resolve(process.cwd(), filepathArgument);
  const entries = parseNdjson(await readFile(filepath, 'utf8'));
  const verdict = verifyChain(entries);
  if (verdict.valid) {
    console.log(`VALID entries=${verdict.checkedCount} rootHash=${verdict.rootHash}`);
    return;
  }
  console.log(`INVALID entriesChecked=${verdict.checkedCount} brokenAtIndex=${String(verdict.brokenAtIndex)} reason=${verdict.reason ?? 'invalid chain'}`);
  process.exitCode = 1;
}

async function main(): Promise<void> {
  const [command, filepath] = process.argv.slice(2);
  if (command === 'verify') {
    await verifyCommand();
  } else if (command === 'verify-log') {
    await verifyLogCommand(filepath);
  } else {
    throw new Error('Usage: latch-cli.ts verify | verify-log <filepath>');
  }
}

main().catch((error: unknown) => {
  console.error(`ERROR ${error instanceof Error ? error.message : 'verification failed'}`);
  process.exitCode = 1;
});