import { NextRequest, NextResponse } from 'next/server';
import { getTripAvailability } from '@/lib/engine';
import { apiErrorResponse } from '@/lib/http/api-response';
import { parseStrictIntegerParam } from '@/lib/http/gds-route';
import { getPublicOperatorBySlug, getTripPosDetail } from '@/lib/services';
import { uuidSchema } from '@/lib/validation';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ operatorSlug: string; tripId: string }> },
) {
  try {
    const { operatorSlug, tripId } = await params;
    const operator = await getPublicOperatorBySlug(operatorSlug);
    if (!operator) {
      return NextResponse.json(
        { error: 'Operator storefront not found', code: 'OPERATOR_NOT_FOUND' },
        { status: 404 },
      );
    }

    const tripParsed = uuidSchema.safeParse(tripId);
    if (!tripParsed.success) {
      return NextResponse.json(
        { error: 'Invalid trip identifier', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const sp = request.nextUrl.searchParams;
    const fromStopIndex = parseStrictIntegerParam(
      sp.get('fromStopIndex'),
      'fromStopIndex',
    );
    const toStopIndex = parseStrictIntegerParam(
      sp.get('toStopIndex'),
      'toStopIndex',
    );

    const [detail, availability] = await Promise.all([
      getTripPosDetail({
        operatorId: operator.id,
        tripId: tripParsed.data,
      }),
      getTripAvailability({
        operatorId: operator.id,
        tripId: tripParsed.data,
        fromStopIndex,
        toStopIndex,
      }),
    ]);

    if (!detail) {
      return NextResponse.json(
        { error: 'Trip not found', code: 'TRIP_NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({
      trip: detail.trip,
      stops: detail.stops,
      availability: {
        ...availability,
        seats: availability.seats.map((seat) => ({
          ...seat,
          // Never expose internal operator/staff lock user IDs publicly
          lockedByUserId: seat.lockedByUserId ? 'HELD' : null,
        })),
      },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
