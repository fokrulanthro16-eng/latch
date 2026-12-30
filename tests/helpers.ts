import { getToolSchema } from '../src/core/toolCatalog';
import { createSeededGovernor } from '../src/core/scenarios';
import type { LatchGovernor } from '../src/core/governor';
import type { ToolCall, ToolSchema } from '../src/core/types';

export function governor(): LatchGovernor {
  return createSeededGovernor();
}

export function schema(name: string): ToolSchema {
  const found = getToolSchema(name);
  if (found === undefined) throw new Error(`Unknown schema ${name}`);
  return found;
}

export function call(
  toolName: string,
  args: Record<string, unknown>,
  overrides: Partial<ToolCall> = {},
): ToolCall {
  return {
    sessionId: 'session-test',
    agentId: 'agent-test',
    toolName,
    arguments: args,
    idempotencyKey: `key-${toolName}`,
    toolSchema: schema(toolName),
    ...overrides,
  };
}