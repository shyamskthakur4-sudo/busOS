import { z } from 'zod';
import {
  bookingPassengerInputSchema,
  passengerGenderSchema,
  paymentModeSchema,
  userRoleSchema,
  uuidSchema,
} from './engine';

export const tripStatusSchema = z.enum([
  'SCHEDULED',
  'DEPARTED',
  'COMPLETED',
  'CANCELLED',
]);

export const bookingStatusSchema = z.enum([
  'CONFIRMED',
  'CANCELLED',
  'PARTIAL_CANCEL',
]);

export const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Travel date must use YYYY-MM-DD format')
  .refine((val) => {
    const [year, month, day] = val.split('-').map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    );
  }, 'Travel date is not a valid calendar date');

export const createTripSchema = z.object({
  routeId: uuidSchema,
  travelDate: isoDateSchema,
  busNumber: z
    .string()
    .trim()
    .min(2, 'Bus number must be at least 2 characters')
    .max(32, 'Bus number must be 32 characters or fewer'),
  driverName: z
    .string()
    .trim()
    .min(2, 'Driver name must be at least 2 characters')
    .max(120, 'Driver name must be 120 characters or fewer'),
  driverPhone: z
    .string()
    .trim()
    .min(5, 'Driver phone must be at least 5 characters')
    .max(24, 'Driver phone must be 24 characters or fewer'),
  status: tripStatusSchema.default('SCHEDULED'),
});

export const bulkScheduleTripsSchema = z.object({
  routeId: uuidSchema,
  startDate: isoDateSchema,
  days: z.number().int().min(1).max(31).default(7),
  busNumber: z
    .string()
    .trim()
    .min(2, 'Bus number must be at least 2 characters')
    .max(32, 'Bus number must be 32 characters or fewer'),
  driverName: z
    .string()
    .trim()
    .min(2, 'Driver name must be at least 2 characters')
    .max(120, 'Driver name must be 120 characters or fewer'),
  driverPhone: z
    .string()
    .trim()
    .min(5, 'Driver phone must be at least 5 characters')
    .max(24, 'Driver phone must be 24 characters or fewer'),
  status: tripStatusSchema.default('SCHEDULED'),
});

export const updateTripSchema = z
  .object({
    busNumber: z
      .string()
      .trim()
      .min(2, 'Bus number must be at least 2 characters')
      .max(32)
      .optional(),
    driverName: z
      .string()
      .trim()
      .min(2, 'Driver name must be at least 2 characters')
      .max(120)
      .optional(),
    driverPhone: z
      .string()
      .trim()
      .min(5, 'Driver phone must be at least 5 characters')
      .max(24)
      .optional(),
    status: tripStatusSchema.optional(),
  })
  .refine(
    (v) => Boolean(v.busNumber || v.driverName || v.driverPhone || v.status),
    { message: 'Provide at least one field to update' },
  );

export const posLockRequestSchema = z
  .object({
    seatCodes: z
      .array(z.string().trim().min(1).max(16))
      .min(1)
      .max(12)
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

export const posReleaseLockRequestSchema = z.object({
  lockIds: z.array(uuidSchema).min(1).optional(),
  seatCodes: z.array(z.string().trim().min(1).max(16)).min(1).optional(),
  fromStopIndex: z.number().int().min(0).optional(),
  toStopIndex: z.number().int().min(1).optional(),
});

export const posConfirmBookingRequestSchema = z
  .object({
    tripId: uuidSchema,
    fromStopIndex: z.number().int().min(0),
    toStopIndex: z.number().int().min(1),
    paymentMode: paymentModeSchema.default('CASH'),
    passengers: z
      .array(bookingPassengerInputSchema)
      .min(1)
      .max(12)
      .refine(
        (list) => new Set(list.map((p) => p.seatCode)).size === list.length,
        { message: 'Duplicate seatCode in passengers list' },
      ),
    lockIds: z.array(uuidSchema).min(1).optional(),
  })
  .refine((v) => v.toStopIndex > v.fromStopIndex, {
    message: 'toStopIndex must be strictly greater than fromStopIndex',
    path: ['toStopIndex'],
  });

export const cancelBookingSchema = z.object({
  operatorId: uuidSchema,
  bookingId: uuidSchema,
  seatCodes: z
    .array(z.string().trim().min(1).max(16))
    .min(1)
    .max(12)
    .refine((codes) => new Set(codes).size === codes.length, {
      message: 'seatCodes must not contain duplicates',
    })
    .optional(),
  actorUserId: uuidSchema,
  actorUserRole: userRoleSchema.optional(),
  reason: z.string().trim().max(240).optional(),
});

export const shiftBookingSeatSchema = z
  .object({
    operatorId: uuidSchema,
    bookingId: uuidSchema,
    fromSeatCode: z.string().trim().min(1).max(16),
    toSeatCode: z.string().trim().min(1).max(16),
    actorUserId: uuidSchema,
    actorUserRole: userRoleSchema.optional(),
  })
  .refine((v) => v.fromSeatCode !== v.toSeatCode, {
    message: 'New seat must be different from current seat',
    path: ['toSeatCode'],
  });

export const searchBookingsQuerySchema = z.object({
  pnr: z.string().trim().max(32).optional(),
  phone: z.string().trim().max(24).optional(),
  travelDate: isoDateSchema.optional(),
  status: bookingStatusSchema.optional(),
  tripId: uuidSchema.optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

export type CreateTripInput = z.input<typeof createTripSchema>;
export type BulkScheduleTripsInput = z.input<typeof bulkScheduleTripsSchema>;
export type UpdateTripInput = z.input<typeof updateTripSchema>;
export type CancelBookingInput = z.input<typeof cancelBookingSchema>;
export type ShiftBookingSeatInput = z.input<typeof shiftBookingSeatSchema>;
export type SearchBookingsQueryInput = z.input<typeof searchBookingsQuerySchema>;
