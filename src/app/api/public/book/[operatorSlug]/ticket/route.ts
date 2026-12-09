import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/http/api-response';
import { getPublicOperatorBySlug, lookupPublicTicket } from '@/lib/services';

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
    const booking = await lookupPublicTicket({
      operatorId: operator.id,
      query: {
        pnr: sp.get('pnr') ?? '',
        phone: sp.get('phone') ?? '',
      },
    });

    if (!booking) {
      return NextResponse.json(
        {
          error: 'No ticket matched that PNR and phone number',
          code: 'TICKET_NOT_FOUND',
        },
        { status: 404 },
      );
    }

    return NextResponse.json({
      operator: {
        id: operator.id,
        name: operator.name,
        slug: operator.slug,
        gstNumber: operator.gstNumber,
        currency: operator.settings.currency ?? 'INR',
      },
      booking,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
