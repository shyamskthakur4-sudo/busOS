import { z } from 'zod';

export const uuidSchema = z.string().uuid();

export const userRoleSchema = z.enum([
  'SUPER_ADMIN',
  'OPERATOR_ADMIN',
  'BRANCH_MANAGER',
  'COUNTER_CLERK',
  'AGENT',
  'CREW',
]);

export const passengerGenderSchema = z.enum(['MALE', 'FEMALE', 'OTHER']);
export const bookingChannelSchema = z.enum(['COUNTER', 'AGENT', 'D2C', 'GDS_API']);
export const paymentModeSchema = z.enum(['WALLET', 'CASH', 'UPI', 'CARD', 'ONLINE']);

const segmentFields = {
  fromStopIndex: z.number().int().min(0),
  toStopIndex: z.number().int().min(1),
};

export const availabilityQuerySchema = z
  .object({
    operatorId: uuidSchema,
    tripId: uuidSchema,
    ...segmentFields,
    userId: uuidSchema.optional(),
    userRole: userRoleSchema.optional(),
  })
  .refine((v) => v.toStopIndex > v.fromStopIndex, {
    message: 'toStopIndex must be greater than fromStopIndex',
    path: ['toStopIndex'],
  });

export const acquireSeatLockSchema = z
  .object({
    operatorId: uuidSchema,
    tripId: uuidSchema,
    seatCodes: z
      .array(z.string().trim().min(1).max(16))
      .min(1)
      .max(12)
      .refine((codes) => new Set(codes).size === codes.length, {
        message: 'seatCodes must not contain duplicates',
      }),
    ...segmentFields,
    userId: uuidSchema,
    userRole: userRoleSchema.optional(),
    ttlSeconds: z.number().int().min(10).max(1800).optional(),
    passengerGenders: z.record(z.string(), passengerGenderSchema).optional(),
  })
  .refine((v) => v.toStopIndex > v.fromStopIndex, {
    message: 'toStopIndex must be greater than fromStopIndex',
    path: ['toStopIndex'],
  });

export const releaseSeatLockSchema = z
  .object({
    operatorId: uuidSchema,
    userId: uuidSchema,
    userRole: userRoleSchema.optional(),
    lockIds: z.array(uuidSchema).min(1).optional(),
    tripId: uuidSchema.optional(),
    seatCodes: z.array(z.string().trim().min(1).max(16)).min(1).optional(),
  })
  .refine((v) => Boolean(v.lockIds?.length || v.tripId), {
    message: 'Either lockIds or tripId must be specified to release locks',
  });

export const bookingPassengerInputSchema = z.object({
  seatCode: z.string().trim().min(1).max(16),
  name: z.string().trim().min(1).max(120),
  age: z.number().int().min(0).max(125),
  gender: passengerGenderSchema,
  phone: z.string().trim().min(5).max(24),
  boardingPoint: z.string().trim().min(1).max(160),
  droppingPoint: z.string().trim().min(1).max(160),
});

export const confirmBookingSchema = z
  .object({
    operatorId: uuidSchema,
    tripId: uuidSchema,
    ...segmentFields,
    bookedByUserId: uuidSchema,
    bookedByUserRole: userRoleSchema.optional(),
    channel: bookingChannelSchema,
    paymentMode: paymentModeSchema.optional(),
    passengers: z
      .array(bookingPassengerInputSchema)
      .min(1)
      .max(12)
      .refine(
        (list) => new Set(list.map((p) => p.seatCode)).size === list.length,
        {
          message: 'Duplicate seatCode in passengers list',
        },
      ),
    lockIds: z.array(uuidSchema).min(1).optional(),
    enforceProvidedLockIds: z.boolean().optional(),
  })
  .refine((v) => v.toStopIndex > v.fromStopIndex, {
    message: 'toStopIndex must be greater than fromStopIndex',
    path: ['toStopIndex'],
  });

export const walletRechargeSchema = z.object({
  operatorId: uuidSchema,
  userId: uuidSchema,
  actorUserRole: userRoleSchema.optional(),
  amount: z.number().positive(),
  referenceId: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(240),
});
