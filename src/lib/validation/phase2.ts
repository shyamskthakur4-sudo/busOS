import { z } from 'zod';
import { coachGridSchema } from './coach';

export const saveCoachLayoutSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z
      .string()
      .trim()
      .min(2, 'Layout name must be at least 2 characters')
      .max(100, 'Layout name must be 100 characters or fewer'),
    busType: z
      .string()
      .trim()
      .min(2, 'Bus type must be at least 2 characters')
      .max(80, 'Bus type must be 80 characters or fewer'),
    grid: coachGridSchema,
  })
  .superRefine((data, ctx) => {
    const bookableByDeck = new Map<'LOWER' | 'UPPER', Set<string>>([
      ['LOWER', new Set()],
      ['UPPER', new Set()],
    ]);
    const allSeatCodes = new Set<string>();
    const occupiedCoords = new Set<string>();
    let bookableCount = 0;

    for (let i = 0; i < data.grid.length; i += 1) {
      const cell = data.grid[i];
      if (cell.row + cell.row_span > 24 || cell.col + cell.col_span > 8) {
        ctx.addIssue({
          code: 'custom',
          message: `Cell at ${cell.deck} (${cell.row}, ${cell.col}) exceeds maximum grid dimensions (24×8)`,
          path: ['grid', i],
        });
      }

      for (let r = cell.row; r < cell.row + cell.row_span; r += 1) {
        for (let c = cell.col; c < cell.col + cell.col_span; c += 1) {
          const coordKey = `${cell.deck}:${r}:${c}`;
          if (occupiedCoords.has(coordKey)) {
            ctx.addIssue({
              code: 'custom',
              message: `Overlapping cells detected at ${cell.deck} row ${r}, col ${c}`,
              path: ['grid', i],
            });
          } else {
            occupiedCoords.add(coordKey);
          }
        }
      }

      if (cell.type === 'SEATER' || cell.type === 'SLEEPER') {
        bookableCount += 1;
        const code = cell.seat_code?.trim();
        if (!code) {
          ctx.addIssue({
            code: 'custom',
            message: 'Bookable seat must have a non-empty seat code',
            path: ['grid', i, 'seat_code'],
          });
          continue;
        }
        if (allSeatCodes.has(code)) {
          ctx.addIssue({
            code: 'custom',
            message: `Duplicate seat code "${code}" found across coach grid`,
            path: ['grid', i, 'seat_code'],
          });
        } else {
          allSeatCodes.add(code);
          bookableByDeck.get(cell.deck)?.add(code);
        }
      }
    }

    if (bookableCount === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Coach layout must include at least 1 SEATER or SLEEPER seat',
        path: ['grid'],
      });
    }

    for (let i = 0; i < data.grid.length; i += 1) {
      const cell = data.grid[i];
      if (
        (cell.type === 'SEATER' || cell.type === 'SLEEPER') &&
        cell.adjacent_seat_code !== null
      ) {
        const adj = cell.adjacent_seat_code.trim();
        if (adj === cell.seat_code) {
          ctx.addIssue({
            code: 'custom',
            message: `Seat "${cell.seat_code}" cannot list itself as adjacent`,
            path: ['grid', i, 'adjacent_seat_code'],
          });
        } else if (!bookableByDeck.get(cell.deck)?.has(adj)) {
          ctx.addIssue({
            code: 'custom',
            message: `Adjacent seat "${adj}" for "${cell.seat_code}" does not exist on the ${cell.deck} deck`,
            path: ['grid', i, 'adjacent_seat_code'],
          });
        }
      }
    }
  });

export const boardingPointInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Boarding point name is required')
    .max(120, 'Boarding point name must be 120 characters or fewer'),
  landmark: z
    .string()
    .trim()
    .max(160, 'Landmark must be 160 characters or fewer')
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  offset_mins: z
    .number()
    .int('Time offset must be a whole number of minutes')
    .min(0, 'Time offset must be >= 0')
    .max(10_080, 'Time offset exceeds maximum route duration'),
});

export const routeStopInputSchema = z
  .object({
    cityName: z
      .string()
      .trim()
      .min(1, 'City name is required')
      .max(100, 'City name must be 100 characters or fewer'),
    arrivalOffsetMins: z
      .number()
      .int('Arrival offset must be an integer')
      .min(0, 'Arrival offset must be >= 0')
      .max(10_080),
    departureOffsetMins: z
      .number()
      .int('Departure offset must be an integer')
      .min(0, 'Departure offset must be >= 0')
      .max(10_080),
    boardingPoints: z.array(boardingPointInputSchema).max(40).default([]),
  })
  .refine((stop) => stop.departureOffsetMins >= stop.arrivalOffsetMins, {
    message: 'Departure offset must be greater than or equal to arrival offset',
    path: ['departureOffsetMins'],
  });

export const saveRouteSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z
      .string()
      .trim()
      .min(2, 'Route name must be at least 2 characters')
      .max(140, 'Route name must be 140 characters or fewer'),
    coachLayoutId: z.string().uuid('Select a valid saved coach layout'),
    isActive: z.boolean().default(true),
    stops: z
      .array(routeStopInputSchema)
      .min(2, 'A route must contain at least 2 stops (Origin and Destination)')
      .max(40, 'A route may contain at most 40 stops'),
  })
  .superRefine((data, ctx) => {
    for (let i = 1; i < data.stops.length; i += 1) {
      const prev = data.stops[i - 1];
      const curr = data.stops[i];
      if (curr.arrivalOffsetMins < prev.departureOffsetMins) {
        ctx.addIssue({
          code: 'custom',
          message: `Stop ${i} (${curr.cityName}) arrival (${curr.arrivalOffsetMins}m) cannot precede Stop ${i - 1} (${prev.cityName}) departure (${prev.departureOffsetMins}m)`,
          path: ['stops', i, 'arrivalOffsetMins'],
        });
      }
    }
  });

export const fareMatrixEntryInputSchema = z
  .object({
    fromStopIndex: z.number().int().min(0),
    toStopIndex: z.number().int().min(1),
    seaterFare: z.number().finite().min(0, 'Seater fare must be >= 0').max(999_999.99),
    sleeperFare: z.number().finite().min(0, 'Sleeper fare must be >= 0').max(999_999.99),
    weekendMultiplier: z
      .number()
      .finite()
      .gt(0, 'Weekend multiplier must be > 0')
      .max(10, 'Weekend multiplier cannot exceed 10x'),
  })
  .refine((entry) => entry.toStopIndex > entry.fromStopIndex, {
    message: 'toStopIndex must be strictly greater than fromStopIndex',
    path: ['toStopIndex'],
  });

export const saveFareMatrixSchema = z
  .object({
    routeId: z.string().uuid(),
    entries: z.array(fareMatrixEntryInputSchema).min(1, 'At least one fare segment is required'),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    for (let i = 0; i < data.entries.length; i += 1) {
      const e = data.entries[i];
      const key = `${e.fromStopIndex}:${e.toStopIndex}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate segment pair ${e.fromStopIndex} -> ${e.toStopIndex}`,
          path: ['entries', i],
        });
      } else {
        seen.add(key);
      }
    }
  });

export const createOperatorSchema = z.object({
  name: z.string().trim().min(2, 'Operator name is required').max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Slug must be at least 2 characters')
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens'),
  gstNumber: z
    .string()
    .trim()
    .max(32)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

export type SaveCoachLayoutInput = z.input<typeof saveCoachLayoutSchema>;
export type SaveRouteInput = z.input<typeof saveRouteSchema>;
export type SaveFareMatrixInput = z.input<typeof saveFareMatrixSchema>;
export type CreateOperatorInput = z.input<typeof createOperatorSchema>;
