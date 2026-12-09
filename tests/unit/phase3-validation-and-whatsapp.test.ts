import { describe, expect, it } from 'vitest';
import {
  buildWhatsAppTicketUrl,
  normalizeWhatsAppPhone,
} from '@/lib/pos/receipt';
import type { BookingDetailRecord } from '@/lib/services/bookings';
import {
  bulkScheduleTripsSchema,
  cancelBookingSchema,
  createTripSchema,
  posConfirmBookingRequestSchema,
  posLockRequestSchema,
  shiftBookingSeatSchema,
} from '@/lib/validation';

describe('Phase 3 Validation Schemas & Ticket Receipt Helpers', () => {
  const validUuid = '11111111-1111-4111-8111-111111111111';
  const validUuid2 = '22222222-2222-4222-8222-222222222222';

  it('validates trip creation and bulk 7-day schedule payloads', () => {
    const validTrip = createTripSchema.safeParse({
      routeId: validUuid,
      travelDate: '2026-12-12',
      busNumber: 'KA-01-F-9988',
      driverName: 'Ramesh Kumar',
      driverPhone: '9880011223',
      status: 'SCHEDULED',
    });
    expect(validTrip.success).toBe(true);

    const invalidCalendarDate = createTripSchema.safeParse({
      routeId: validUuid,
      travelDate: '2026-02-30',
      busNumber: 'KA-01-F-9988',
      driverName: 'Ramesh Kumar',
      driverPhone: '9880011223',
    });
    expect(invalidCalendarDate.success).toBe(false);

    const validBulk = bulkScheduleTripsSchema.safeParse({
      routeId: validUuid,
      startDate: '2026-12-12',
      days: 7,
      busNumber: 'KA-01-F-9988',
      driverName: 'Ramesh Kumar',
      driverPhone: '9880011223',
    });
    expect(validBulk.success).toBe(true);
  });

  it('validates POS lock, confirm, cancel, and seat shift payloads', () => {
    expect(
      posLockRequestSchema.safeParse({
        seatCodes: ['L1', 'L2'],
        fromStopIndex: 0,
        toStopIndex: 2,
      }).success,
    ).toBe(true);

    expect(
      posLockRequestSchema.safeParse({
        seatCodes: ['L1', 'L1'],
        fromStopIndex: 0,
        toStopIndex: 2,
      }).success,
    ).toBe(false);

    expect(
      posConfirmBookingRequestSchema.safeParse({
        tripId: validUuid,
        fromStopIndex: 1,
        toStopIndex: 3,
        paymentMode: 'UPI',
        passengers: [
          {
            seatCode: 'L1',
            name: 'Ananya Rao',
            age: 28,
            gender: 'FEMALE',
            phone: '9880011223',
            boardingPoint: 'Hebbal Flyover',
            droppingPoint: 'Kurnool Stand',
          },
        ],
      }).success,
    ).toBe(true);

    expect(
      cancelBookingSchema.safeParse({
        operatorId: validUuid,
        bookingId: validUuid2,
        seatCodes: ['L1'],
        actorUserId: validUuid,
      }).success,
    ).toBe(true);

    expect(
      shiftBookingSeatSchema.safeParse({
        operatorId: validUuid,
        bookingId: validUuid2,
        fromSeatCode: 'L1',
        toSeatCode: 'L1',
        actorUserId: validUuid,
      }).success,
    ).toBe(false);
  });

  it('formats WhatsApp share URLs with normalized phone and prefilled ticket details', () => {
    expect(normalizeWhatsAppPhone('98800-11223')).toBe('919880011223');
    expect(normalizeWhatsAppPhone('+91 98800 11223')).toBe('919880011223');

    const booking: BookingDetailRecord = {
      id: validUuid,
      operatorId: validUuid2,
      pnr: 'BOS7K9M4X2',
      tripId: validUuid,
      travelDate: '2026-12-12',
      busNumber: 'KA-01-F-9988',
      tripStatus: 'SCHEDULED',
      routeId: validUuid,
      routeName: 'Bengaluru -> Hyderabad Express',
      fromStopIndex: 0,
      toStopIndex: 2,
      fromCity: 'Bengaluru',
      toCity: 'Anantapur',
      bookedByUserId: validUuid,
      bookedByUserName: 'Counter Clerk',
      channel: 'COUNTER',
      totalFare: '787.50',
      gstAmount: '37.50',
      netPaidAmount: '787.50',
      commissionAmount: '0.00',
      refundedAmount: '0.00',
      status: 'CONFIRMED',
      createdAt: new Date('2026-12-07T10:00:00Z'),
      passengers: [
        {
          id: validUuid,
          seatCode: 'L1',
          name: 'Priya Nair',
          age: 27,
          gender: 'FEMALE',
          phone: '9880011223',
          boardingPoint: 'Majestic Terminal',
          droppingPoint: 'Anantapur Bypass',
          isBoarded: false,
          status: 'CONFIRMED',
        },
      ],
      ledgerEntries: [],
    };

    const url = buildWhatsAppTicketUrl(booking, 'SRS Express', 'INR');
    expect(url.startsWith('https://wa.me/919880011223?text=')).toBe(true);
    const decoded = decodeURIComponent(url.split('?text=')[1]);
    expect(decoded).toContain('BOS7K9M4X2');
    expect(decoded).toContain('Bengaluru -> Hyderabad Express');
    expect(decoded).toContain('L1 (Priya Nair)');
    expect(decoded).toContain('Majestic Terminal');
  });
});
