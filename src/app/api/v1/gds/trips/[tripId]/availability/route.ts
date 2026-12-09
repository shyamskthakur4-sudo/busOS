import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/http/api-response';
import { parseStrictIntegerParam } from '@/lib/http/gds-route';
import { authenticateGdsApiKey, gdsGetTripAvailability } from '@/lib/services';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ tripId: string }> },
) {
  try {
    const auth = await authenticateGdsApiKey(request.headers.get('x-api-key'));
    const { tripId } = await params;
    const sp = request.nextUrl.searchParams;

    const fromStopIndex = parseStrictIntegerParam(
      sp.get('from_stop_index'),
      'from_stop_index',
    );
    const toStopIndex = parseStrictIntegerParam(
      sp.get('to_stop_index'),
      'to_stop_index',
    );

    const { availability, stops } = await gdsGetTripAvailability({
      auth,
      tripId,
      fromStopIndex,
      toStopIndex,
    });

    return NextResponse.json({
      trip_id: availability.tripId,
      operator_id: availability.operatorId,
      route_id: availability.routeId,
      travel_date: availability.travelDate,
      from_stop_index: availability.fromStopIndex,
      to_stop_index: availability.toStopIndex,
      is_weekend: availability.isWeekend,
      weekend_multiplier: availability.weekendMultiplier,
      gst_rate_pct: availability.gstRatePct,
      currency: auth.currency,
      summary: {
        total_bookable_seats: availability.summary.totalBookableSeats,
        available_count: availability.summary.availableCount,
        booked_count: availability.summary.bookedCount,
        locked_count: availability.summary.lockedCount,
        female_only_count: availability.summary.femaleOnlyCount,
        male_only_count: availability.summary.maleOnlyCount,
      },
      stops,
      seats: availability.seats.map((seat) => ({
        seat_code: seat.seatCode,
        deck: seat.deck,
        row: seat.row,
        col: seat.col,
        row_span: seat.rowSpan,
        col_span: seat.colSpan,
        type: seat.type,
        is_window: seat.isWindow,
        adjacent_seat_code: seat.adjacentSeatCode,
        status: seat.status,
        ladies_only: seat.status === 'FEMALE_ONLY',
        male_only: seat.status === 'MALE_ONLY',
        restriction_reason: seat.restrictionReason,
        base_fare: seat.baseFare,
        gst_amount: seat.gstAmount,
        total_fare: seat.totalFare,
        lock_expires_at: seat.lockExpiresAt,
      })),
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
