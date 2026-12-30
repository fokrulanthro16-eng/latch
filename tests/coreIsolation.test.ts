import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const coreFiles = [
  'src/core/auditChain.ts', 'src/core/crypto.ts', 'src/core/governor.ts', 'src/core/iban.ts',
  'src/core/immutable.ts', 'src/core/inputGuard.ts', 'src/core/mcpInterceptor.ts',
  'src/core/schemaPin.ts', 'src/core/scenarios.ts', 'src/core/shadowLedger.ts',
  'src/core/taint.ts', 'src/core/toolCatalog.ts', 'src/core/types.ts', 'src/core/index.ts',
];

describe('core isolation', () => {
  it('uses only relative imports and no Node-only APIs or any types', () => {
    for (const path of coreFiles) {
      const source = readFileSync(path, 'utf8');
      expect(source).not.toMatch(/from\s+['"]node:/);
      expect(source).not.toMatch(/\bany\b/);
      const imports = source.matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g);
      for (const match of imports) expect(match[1]?.startsWith('.')).toBe(true);
    }
  });
});