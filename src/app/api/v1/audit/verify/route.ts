import { parseNdjson, verifyChain } from '../../../../../core/auditChain';

export async function POST(request: Request): Promise<Response> {
  const raw = await request.text();
  try {
    const verdict = verifyChain(parseNdjson(raw));
    return Response.json(verdict);
  } catch (error) {
    return Response.json({
      valid: false,
      checkedCount: 0,
      rootHash: '0'.repeat(64),
      brokenAtIndex: 0,
      reason: error instanceof Error ? error.message : 'Invalid audit log',
    }, { status: 400 });
  }
}