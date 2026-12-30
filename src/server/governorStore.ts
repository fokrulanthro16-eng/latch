import { LatchGovernor } from '../core/governor';
import { McpJsonRpcInterceptor } from '../core/mcpInterceptor';
import { createSeededGovernor } from '../core/scenarios';

export interface ServerRuntime {
  governor: LatchGovernor;
  interceptor: McpJsonRpcInterceptor;
}

function createRuntime(): ServerRuntime {
  const governor = createSeededGovernor();
  return { governor, interceptor: new McpJsonRpcInterceptor(governor) };
}

let runtime = createRuntime();

export function getServerRuntime(): ServerRuntime {
  return runtime;
}

export function resetServerRuntime(): ServerRuntime {
  runtime = createRuntime();
  return runtime;
}