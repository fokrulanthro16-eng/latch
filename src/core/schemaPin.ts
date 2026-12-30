import { canonicalize, sha256 } from './crypto';
import type { ReasonCode, ToolSchema } from './types';

export interface SchemaVerification {
  valid: boolean;
  reasonCode?: Extract<ReasonCode, 'UNREGISTERED_TOOL' | 'SCHEMA_DRIFT_DETECTED'>;
  expectedHash?: string;
  observedHash: string;
}

export function hashToolSchema(schema: ToolSchema): string {
  return sha256(canonicalize({
    name: schema.name,
    version: schema.version,
    description: schema.description,
    inputSchema: schema.inputSchema,
    riskTier: schema.riskTier,
  }));
}

export class SchemaPinRegistry {
  private readonly pins = new Map<string, string>();

  constructor(schemas: ToolSchema[] = []) {
    for (const schema of schemas) this.pin(schema);
  }

  pin(schema: ToolSchema): string {
    const digest = hashToolSchema(schema);
    this.pins.set(schema.name, digest);
    return digest;
  }

  getPinnedHash(name: string): string | undefined {
    return this.pins.get(name);
  }

  getPinnedHashes(): Record<string, string> {
    return Object.fromEntries([...this.pins.entries()].sort(([left], [right]) => left.localeCompare(right)));
  }

  verifySchema(schema: ToolSchema): SchemaVerification {
    const observedHash = hashToolSchema(schema);
    const expectedHash = this.pins.get(schema.name);
    if (expectedHash === undefined) {
      return { valid: false, reasonCode: 'UNREGISTERED_TOOL', observedHash };
    }
    if (expectedHash !== observedHash) {
      return { valid: false, reasonCode: 'SCHEMA_DRIFT_DETECTED', expectedHash, observedHash };
    }
    return { valid: true, expectedHash, observedHash };
  }
}