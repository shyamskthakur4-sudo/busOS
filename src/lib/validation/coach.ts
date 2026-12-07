import { z } from 'zod';

export const deckTypeSchema = z.enum(['LOWER', 'UPPER']);
export const seatCellTypeSchema = z.enum(['SEATER', 'SLEEPER', 'AISLE', 'EMPTY']);
export const seatGenderQuotaSchema = z.enum(['FEMALE_ONLY', 'MALE_ONLY']);

export const coachGridCellSchema = z
  .object({
    seat_code: z.string().trim().min(1).max(16).nullable(),
    deck: deckTypeSchema,
    row: z.number().int().min(0),
    col: z.number().int().min(0),
    row_span: z.number().int().min(1).max(4).default(1),
    col_span: z.number().int().min(1).max(4).default(1),
    type: seatCellTypeSchema,
    is_window: z.boolean().default(false),
    adjacent_seat_code: z.string().trim().min(1).max(16).nullable(),
    gender_quota: seatGenderQuotaSchema.nullable().optional(),
  })
  .superRefine((cell, ctx) => {
    const isBookable = cell.type === 'SEATER' || cell.type === 'SLEEPER';
    if (isBookable && !cell.seat_code) {
      ctx.addIssue({
        code: 'custom',
        message: 'Bookable SEATER/SLEEPER cell must have a non-null seat_code',
        path: ['seat_code'],
      });
    }
    if (!isBookable && cell.seat_code !== null) {
      ctx.addIssue({
        code: 'custom',
        message: 'AISLE/EMPTY structural cell must have seat_code = null',
        path: ['seat_code'],
      });
    }
  });

export const coachGridSchema = z.array(coachGridCellSchema).min(1);
