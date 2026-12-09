import { z } from 'zod';
import {
  bookingPassengerInputSchema,
  passengerGenderSchema,
  uuidSchema,
} from './engine';
import { isoDateSchema } from './phase3';

export const createGdsApiKeySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Key name must be at least 2 characters')
    .max(80, 'Key name must be 80 characters or fewer'),
});

export const idempotencyKeyHeaderSchema = z
  .string()
  .trim()
  .min(1, 'Idempotency-Key header cannot be empty')
  .max(128, 'Idempotency-Key header must be 128 characters or fewer');

export const gdsTripsSearchQuerySchema = z
  .object({
    from: z
      .string()
      .trim()
      .min(1, 'from city is required')
      .max(120, 'from city is too long'),
    to: z
      .string()
      .trim()
      .min(1, 'to city is required')
      .max(120, 'to city is too long'),
    date: isoDateSchema,
  })
  .refine((v) => v.from.toLowerCase() !== v.to.toLowerCase(), {
    message: 'Origin and destination cities must be different',
    path: ['to'],
  });

export const gdsAvailabilityQuerySchema = z
  .object({
    from_stop_index: z.number().int().min(0),
    to_stop_index: z.number().int().min(1),
  })
  .refine((v) => v.to_stop_index > v.from_stop_index, {
    message: 'to_stop_index must be strictly greater than from_stop_index',
    path: ['to_stop_index'],
  });

export const gdsAcquireLockBodySchema = z
  .object({
    seat_codes: z
      .array(z.string().trim().min(1).max(16))
      .min(1, 'At least one seat_code is required')
      .max(12, 'Cannot lock more than 12 seats in a single request')
      .refine((codes) => new Set(codes).size === codes.length, {
        message: 'seat_codes must not contain duplicates',
      }),
    from_stop_index: z.number().int().min(0),
    to_stop_index: z.number().int().min(1),
    passenger_genders: z.record(z.string(), passengerGenderSchema).optional(),
  })
  .strict()
  .refine((v) => v.to_stop_index > v.from_stop_index, {
    message: 'to_stop_index must be strictly greater than from_stop_index',
    path: ['to_stop_index'],
  });

export const gdsPassengerBodySchema = z
  .object({
    seat_code: z.string().trim().min(1).max(16),
    name: z.string().trim().min(1).max(120),
    age: z.number().int().min(0).max(125),
    gender: passengerGenderSchema,
    phone: z.string().trim().min(5).max(24),
    boarding_point: z.string().trim().min(1).max(160),
    dropping_point: z.string().trim().min(1).max(160),
  })
  .strict();

export const gdsCreateBookingBodySchema = z
  .object({
    trip_id: uuidSchema,
    from_stop_index: z.number().int().min(0),
    to_stop_index: z.number().int().min(1),
    payment_mode: z.enum(['ONLINE', 'UPI', 'CARD', 'WALLET']).default('ONLINE'),
    passengers: z
      .array(gdsPassengerBodySchema)
      .min(1, 'At least one passenger is required')
      .max(12, 'Maximum 12 passengers per GDS booking')
      .refine(
        (list) => new Set(list.map((p) => p.seat_code)).size === list.length,
        { message: 'Duplicate seat_code in passengers list' },
      ),
    lock_ids: z.array(uuidSchema).min(1).optional(),
  })
  .strict()
  .refine((v) => v.to_stop_index > v.from_stop_index, {
    message: 'to_stop_index must be strictly greater than from_stop_index',
    path: ['to_stop_index'],
  });

export const gdsCancelBookingBodySchema = z
  .object({
    seat_codes: z
      .array(z.string().trim().min(1).max(16))
      .min(1)
      .max(12)
      .refine((codes) => new Set(codes).size === codes.length, {
        message: 'seat_codes must not contain duplicates',
      })
      .optional(),
    reason: z.string().trim().max(240).optional(),
  })
  .strict();

export const d2cTripSearchQuerySchema = z
  .object({
    from: z.string().trim().min(1, 'Select departure city').max(120),
    to: z.string().trim().min(1, 'Select destination city').max(120),
    date: isoDateSchema,
  })
  .refine((v) => v.from.toLowerCase() !== v.to.toLowerCase(), {
    message: 'Departure and destination cities must be different',
    path: ['to'],
  });

export const d2cAcquireLockRequestSchema = z
  .object({
    seatCodes: z
      .array(z.string().trim().min(1).max(16))
      .min(1)
      .max(6, 'You can lock up to 6 seats per online booking')
      .refine((codes) => new Set(codes).size === codes.length, {
        message: 'Duplicate seat codes are not allowed',
      }),
    fromStopIndex: z.number().int().min(0),
    toStopIndex: z.number().int().min(1),
    passengerGenders: z.record(z.string(), passengerGenderSchema).optional(),
  })
  .refine((v) => v.toStopIndex > v.fromStopIndex, {
    message: 'toStopIndex must be strictly greater than fromStopIndex',
    path: ['toStopIndex'],
  });

export const d2cReleaseLockRequestSchema = z.object({
  lockIds: z.array(uuidSchema).min(1).max(24),
});

export const d2cConfirmBookingRequestSchema = z
  .object({
    tripId: uuidSchema,
    fromStopIndex: z.number().int().min(0),
    toStopIndex: z.number().int().min(1),
    paymentMode: z.enum(['UPI', 'CARD', 'ONLINE']).default('UPI'),
    paymentReference: z.string().trim().min(3).max(120).optional(),
    passengers: z
      .array(bookingPassengerInputSchema)
      .min(1)
      .max(6)
      .refine(
        (list) => new Set(list.map((p) => p.seatCode)).size === list.length,
        { message: 'Duplicate seatCode in passengers list' },
      ),
    lockIds: z
      .array(uuidSchema)
      .min(1, 'Select and hold your seats before confirming payment'),
  })
  .refine((v) => v.toStopIndex > v.fromStopIndex, {
    message: 'toStopIndex must be strictly greater than fromStopIndex',
    path: ['toStopIndex'],
  });

export const d2cTicketLookupQuerySchema = z.object({
  pnr: z
    .string()
    .trim()
    .min(3, 'Enter a valid PNR number')
    .max(32, 'PNR is too long'),
  phone: z
    .string()
    .trim()
    .min(5, 'Enter the passenger phone number used at booking')
    .max(24, 'Phone number is too long'),
});

export type CreateGdsApiKeyInput = z.input<typeof createGdsApiKeySchema>;
export type GdsTripsSearchQueryInput = z.input<typeof gdsTripsSearchQuerySchema>;
export type GdsAcquireLockBodyInput = z.input<typeof gdsAcquireLockBodySchema>;
export type GdsCreateBookingBodyInput = z.input<typeof gdsCreateBookingBodySchema>;
export type GdsCancelBookingBodyInput = z.input<typeof gdsCancelBookingBodySchema>;
export type D2cTripSearchQueryInput = z.input<typeof d2cTripSearchQuerySchema>;
export type D2cConfirmBookingRequestInput = z.input<
  typeof d2cConfirmBookingRequestSchema
>;
export type D2cTicketLookupQueryInput = z.input<typeof d2cTicketLookupQuerySchema>;
