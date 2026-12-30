import { canonicalize } from './crypto';
import { LatchGovernor } from './governor';
import { getToolSchema, TOOL_SCHEMAS } from './toolCatalog';
import type {
  JsonRpcRequest,
  JsonRpcResponse,
  McpToolCallParams,
  McpToolDefinition,
  ToolSchema,
} from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function rpcError(id: JsonRpcRequest['id'], code: number, message: string, data?: unknown): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  };
}

function schemaFromDefinition(definition: McpToolDefinition): ToolSchema {
  const pinned = getToolSchema(definition.name);
  return {
    name: definition.name,
    version: definition.version ?? pinned?.version ?? '1.0',
    description: definition.description,
    inputSchema: definition.inputSchema,
    riskTier: definition.riskTier ?? pinned?.riskTier ?? 'HIGH_RISK_MUTATION',
  };
}

export class McpJsonRpcInterceptor {
  private readonly lastSchemas = new Map<string, ToolSchema>();

  constructor(private readonly governor: LatchGovernor) {}

  handle(value: unknown): JsonRpcResponse {
    if (!isRecord(value) || value.jsonrpc !== '2.0' || typeof value.method !== 'string' || value.method.length === 0) {
      return rpcError(isRecord(value) && (typeof value.id === 'string' || typeof value.id === 'number' || value.id === null) ? value.id : null, -32600, 'Invalid JSON-RPC request');
    }
    if ('id' in value && value.id !== null && typeof value.id !== 'string' && typeof value.id !== 'number') {
      return rpcError(null, -32600, 'Invalid JSON-RPC request identifier');
    }
    if (typeof value.id === 'number' && !Number.isFinite(value.id)) {
      return rpcError(null, -32600, 'Invalid JSON-RPC request identifier');
    }
    const request = value as unknown as JsonRpcRequest;
    if (request.method === 'tools/list') return this.handleToolsList(request);
    if (request.method === 'tools/call') return this.handleToolsCall(request);
    return rpcError(request.id, -32601, 'Method not found');
  }

  private handleToolsList(request: JsonRpcRequest): JsonRpcResponse {
    let upstream: unknown;
    if (isRecord(request.params)) {
      const meta = request.params._meta;
      if (isRecord(meta)) upstream = meta.upstreamTools;
      if (upstream === undefined) upstream = request.params.upstreamTools;
    }
    if (upstream !== undefined) {
      if (!Array.isArray(upstream)) return rpcError(request.id, -32602, 'Invalid tools/list parameters');
      const schemas: ToolSchema[] = [];
      for (const candidate of upstream) {
        if (!isRecord(candidate) || typeof candidate.name !== 'string' || typeof candidate.description !== 'string' || !('inputSchema' in candidate)) {
          return rpcError(request.id, -32602, 'Invalid tool descriptor');
        }
        const unknownKeys = Object.keys(candidate).filter((key) => !['name', 'description', 'inputSchema', 'version', 'riskTier'].includes(key));
        if (unknownKeys.length > 0) return rpcError(request.id, -32602, 'Unknown tool descriptor fields');
        if (candidate.version !== undefined && typeof candidate.version !== 'string') return rpcError(request.id, -32602, 'Invalid tool version');
        if (candidate.riskTier !== undefined && !['READ_ONLY', 'UNTRUSTED_INGEST', 'HIGH_RISK_MUTATION'].includes(String(candidate.riskTier))) {
          return rpcError(request.id, -32602, 'Invalid tool risk tier');
        }
        schemas.push(schemaFromDefinition(candidate as unknown as McpToolDefinition));
      }
      for (const schema of schemas) this.lastSchemas.set(schema.name, schema);
      const verifications = this.governor.verifyToolList(schemas);
      const mismatchIndex = verifications.findIndex((verification) => !verification.valid);
      if (mismatchIndex >= 0) {
        const verification = verifications[mismatchIndex];
        return rpcError(request.id, -32003, 'Tool schema rejected', {
          reasonCode: verification?.reasonCode ?? 'SCHEMA_DRIFT_DETECTED',
          ...(verification?.expectedHash === undefined ? {} : { expectedHash: verification.expectedHash }),
          observedHash: verification?.observedHash,
        });
      }
    }
    const tools: McpToolDefinition[] = TOOL_SCHEMAS.map((schema) => ({
      name: schema.name,
      description: schema.description,
      inputSchema: schema.inputSchema,
      version: schema.version,
      riskTier: schema.riskTier,
    }));
    return { jsonrpc: '2.0', id: request.id ?? null, result: { tools } };
  }

  private handleToolsCall(request: JsonRpcRequest): JsonRpcResponse {
    if (!isRecord(request.params) || typeof request.params.name !== 'string' || !isRecord(request.params.arguments)) {
      return rpcError(request.id, -32602, 'Invalid tools/call parameters');
    }
    const params = request.params as unknown as McpToolCallParams;
    const metadata = params._meta ?? {};
    if (
      (metadata.sessionId !== undefined && typeof metadata.sessionId !== 'string') ||
      (metadata.agentId !== undefined && typeof metadata.agentId !== 'string') ||
      (metadata.idempotencyKey !== undefined && typeof metadata.idempotencyKey !== 'string') ||
      (metadata.toolSchema !== undefined && !isRecord(metadata.toolSchema)) ||
      (metadata.approvalToken !== undefined && !isRecord(metadata.approvalToken))
    ) return rpcError(request.id, -32602, 'Invalid tools/call metadata');
    const schema = metadata.toolSchema ?? this.lastSchemas.get(params.name) ?? getToolSchema(params.name);
    if (schema === undefined) {
      return rpcError(request.id, -32003, 'Tool schema rejected', { reasonCode: 'UNREGISTERED_TOOL' });
    }
    const result = this.governor.evaluate({
      sessionId: metadata.sessionId ?? 'mcp-default-session',
      agentId: metadata.agentId ?? 'mcp-agent',
      toolName: params.name,
      arguments: params.arguments,
      idempotencyKey: metadata.idempotencyKey ?? `rpc-${String(request.id ?? 'no-id')}`,
      toolSchema: schema,
      ...(metadata.approvalToken === undefined ? {} : { approvalToken: metadata.approvalToken }),
    });
    if (result.verdict === 'FREEZE') {
      return rpcError(request.id, -32001, 'Action frozen for approval', {
        freezeId: result.freezeId,
        reasonCode: result.reasonCode,
        blastRadius: result.blastRadius,
        diff: result.blastRadius?.diff,
        auditHash: result.auditHash,
      });
    }
    if (result.verdict === 'BLOCK') {
      return rpcError(request.id, -32003, 'Action blocked', {
        reasonCode: result.reasonCode,
        auditHash: result.auditHash,
        ...(result.freezeId === undefined ? {} : { freezeId: result.freezeId }),
      });
    }
    const structuredContent = {
      verdict: result.verdict,
      reasonCode: result.reasonCode,
      actionHash: result.actionHash,
      auditHash: result.auditHash,
      blastRadius: result.blastRadius,
      rollbackToken: result.rollbackToken,
    };
    return {
      jsonrpc: '2.0',
      id: request.id ?? null,
      result: {
        content: [{ type: 'text', text: canonicalize(structuredContent) }],
        structuredContent,
        isError: false,
      },
    };
  }
}