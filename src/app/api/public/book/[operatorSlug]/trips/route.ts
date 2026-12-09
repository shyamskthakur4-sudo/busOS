import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/http/api-response';
import { getPublicOperatorBySlug, searchSegmentTrips } from '@/lib/services';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ operatorSlug: string }> },
) {
  try {
    const { operatorSlug } = await params;
    const operator = await getPublicOperatorBySlug(operatorSlug);
    if (!operator) {
      return NextResponse.json(
        { error: 'Operator storefront not found', code: 'OPERATOR_NOT_FOUND' },
        { status: 404 },
      );
    }

    const sp = request.nextUrl.searchParams;
    const trips = await searchSegmentTrips({
      operatorId: operator.id,
      query: {
        from: sp.get('from') ?? '',
        to: sp.get('to') ?? '',
        date: sp.get('date') ?? '',
      },
    });

    return NextResponse.json({
      operator: {
        id: operator.id,
        name: operator.name,
        slug: operator.slug,
      },
      trips,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
