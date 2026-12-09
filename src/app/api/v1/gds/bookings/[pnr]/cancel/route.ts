import { NextRequest } from 'next/server';
import { apiErrorResponse } from '@/lib/http/api-response';
import { gdsJsonResponse, parseJsonBodyStrict } from '@/lib/http/gds-route';
import { authenticateGdsApiKey, gdsCancelBookingByPnr } from '@/lib/services';
import type { GdsCancelBookingBodyInput } from '@/lib/validation';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ pnr: string }> },
) {
  try {
    const auth = await authenticateGdsApiKey(request.headers.get('x-api-key'));
    const { pnr } = await params;
    const body = (await parseJsonBodyStrict(request, {
      allowEmpty: true,
    })) as GdsCancelBookingBodyInput;

    const result = await gdsCancelBookingByPnr({
      auth,
      pnr,
      idempotencyKey: request.headers.get('idempotency-key'),
      requestPath: request.nextUrl.pathname,
      payload: body,
    });

    return gdsJsonResponse(result.body, result.status, result.replayed);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
