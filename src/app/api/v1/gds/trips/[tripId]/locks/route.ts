import { NextRequest } from 'next/server';
import { apiErrorResponse } from '@/lib/http/api-response';
import { gdsJsonResponse, parseJsonBodyStrict } from '@/lib/http/gds-route';
import { authenticateGdsApiKey, gdsAcquireSeatLocks } from '@/lib/services';
import type { GdsAcquireLockBodyInput } from '@/lib/validation';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ tripId: string }> },
) {
  try {
    const auth = await authenticateGdsApiKey(request.headers.get('x-api-key'));
    const { tripId } = await params;
    const body = (await parseJsonBodyStrict(request)) as GdsAcquireLockBodyInput;

    const result = await gdsAcquireSeatLocks({
      auth,
      tripId,
      idempotencyKey: request.headers.get('idempotency-key'),
      requestPath: request.nextUrl.pathname,
      payload: body,
    });

    return gdsJsonResponse(result.body, result.status, result.replayed);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
