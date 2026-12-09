import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/http/api-response';
import { authenticateGdsApiKey, gdsSearchTrips } from '@/lib/services';

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateGdsApiKey(request.headers.get('x-api-key'));
    const sp = request.nextUrl.searchParams;
    const trips = await gdsSearchTrips({
      auth,
      query: {
        from: sp.get('from') ?? '',
        to: sp.get('to') ?? '',
        date: sp.get('date') ?? '',
      },
    });

    return NextResponse.json({
      operator: {
        id: auth.operatorId,
        name: auth.operatorName,
        slug: auth.operatorSlug,
      },
      query: {
        from: sp.get('from')?.trim() ?? '',
        to: sp.get('to')?.trim() ?? '',
        date: sp.get('date')?.trim() ?? '',
      },
      trips,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
