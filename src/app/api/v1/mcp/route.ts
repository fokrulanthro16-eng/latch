import { getServerRuntime, resetServerRuntime } from '../../../../server/governorStore';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export async function GET(): Promise<Response> {
  const { governor } = getServerRuntime();
  return Response.json({
    schemaHashes: governor.getPinnedSchemas(),
    policy: governor.getPolicy(),
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json() as unknown;
  } catch {
    return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 });
  }
  if (isRecord(body) && body.reset === true) resetServerRuntime();
  return Response.json(getServerRuntime().interceptor.handle(body));
}