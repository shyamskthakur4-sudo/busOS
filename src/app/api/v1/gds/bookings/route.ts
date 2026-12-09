import { NextRequest } from 'next/server';
import { apiErrorResponse } from '@/lib/http/api-response';
import { gdsJsonResponse, parseJsonBodyStrict } from '@/lib/http/gds-route';
import { authenticateGdsApiKey, gdsCreateBooking } from '@/lib/services';
import type { GdsCreateBookingBodyInput } from '@/lib/validation';

export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateGdsApiKey(request.headers.get('x-api-key'));
    const body = (await parseJsonBodyStrict(request)) as GdsCreateBookingBodyInput;

    const result = await gdsCreateBooking({
      auth,
      idempotencyKey: request.headers.get('idempotency-key'),
      requestPath: request.nextUrl.pathname,
      payload: body,
    });

    return gdsJsonResponse(result.body, result.status, result.replayed);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
