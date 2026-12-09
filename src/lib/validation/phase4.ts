import { z } from 'zod';
import { bookingPassengerInputSchema, uuidSchema } from './engine';
import { isoDateSchema } from './phase3';

export const createAgentSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Agent name must be at least 2 characters')
    .max(120, 'Agent name must be 120 characters or fewer'),
  phone: z
    .string()
    .trim()
    .min(5, 'Phone number must be at least 5 characters')
    .max(24, 'Phone number must be 24 characters or fewer'),
  creditLimit: z
    .number()
    .min(0, 'Credit limit cannot be negative')
    .max(10_000_000, 'Credit limit exceeds maximum allowed'),
  commissionPct: z
    .number()
    .min(0, 'Commission percentage cannot be negative')
    .max(100, 'Commission percentage cannot exceed 100%'),
  isActive: z.boolean().default(true),
  initialDeposit: z
    .number()
    .min(0, 'Initial deposit cannot be negative')
    .max(10_000_000)
    .optional(),
  initialReferenceId: z.string().trim().max(120).optional(),
  initialDescription: z.string().trim().max(240).optional(),
});

export const updateAgentSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Agent name must be at least 2 characters')
      .max(120)
      .optional(),
    phone: z
      .string()
      .trim()
      .min(5, 'Phone number must be at least 5 characters')
      .max(24)
      .optional(),
    creditLimit: z
      .number()
      .min(0, 'Credit limit cannot be negative')
      .max(10_000_000)
      .optional(),
    commissionPct: z
      .number()
      .min(0, 'Commission percentage cannot be negative')
      .max(100, 'Commission percentage cannot exceed 100%')
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.fullName !== undefined ||
      v.phone !== undefined ||
      v.creditLimit !== undefined ||
      v.commissionPct !== undefined ||
      v.isActive !== undefined,
    { message: 'Provide at least one agent field to update' },
  );

export const adjustAgentWalletSchema = z.object({
  type: z.enum(['CREDIT', 'DEBIT']),
  amount: z
    .number()
    .positive('Amount must be greater than 0')
    .max(10_000_000, 'Amount exceeds single transaction cap'),
  referenceId: z
    .string()
    .trim()
    .min(2, 'Enter a reference / UTR number (minimum 2 characters)')
    .max(120, 'Reference / UTR number must be 120 characters or fewer'),
  description: z
    .string()
    .trim()
    .min(2, 'Enter a description (minimum 2 characters)')
    .max(240, 'Description must be 240 characters or fewer'),
});

export const agentLedgerQuerySchema = z
  .object({
    fromDate: isoDateSchema.optional(),
    toDate: isoDateSchema.optional(),
    type: z.enum(['ALL', 'CREDIT', 'DEBIT']).default('ALL'),
    search: z.string().trim().max(120).optional(),
    limit: z.number().int().min(1).max(1000).default(200),
  })
  .refine((v) => !(v.fromDate && v.toDate && v.fromDate > v.toDate), {
    message: 'From date must be on or before To date',
    path: ['toDate'],
  });

export const agentConfirmBookingRequestSchema = z
  .object({
    tripId: uuidSchema,
    fromStopIndex: z.number().int().min(0),
    toStopIndex: z.number().int().min(1),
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

export const crewBoardingToggleSchema = z.object({
  passengerId: uuidSchema,
  isBoarded: z.boolean(),
});

export const crewTripsQuerySchema = z.object({
  travelDate: isoDateSchema.optional(),
  includeAllDates: z.boolean().optional(),
});

export type CreateAgentInput = z.input<typeof createAgentSchema>;
export type UpdateAgentInput = z.input<typeof updateAgentSchema>;
export type AdjustAgentWalletInput = z.input<typeof adjustAgentWalletSchema>;
export type AgentLedgerQueryInput = z.input<typeof agentLedgerQuerySchema>;
export type AgentConfirmBookingRequestInput = z.input<
  typeof agentConfirmBookingRequestSchema
>;
export type CrewBoardingToggleInput = z.input<typeof crewBoardingToggleSchema>;
export type CrewTripsQueryInput = z.input<typeof crewTripsQuerySchema>;
