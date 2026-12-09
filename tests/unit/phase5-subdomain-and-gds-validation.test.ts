import { describe, expect, it } from 'vitest';
import {
  extractOperatorSlugFromHost,
  resolveSubdomainBookRewrite,
} from '@/lib/routing/subdomain';
import {
  computeIdempotencyRequestHash,
  hashGdsApiKey,
} from '@/lib/services/gds';
import {
  d2cConfirmBookingRequestSchema,
  d2cTicketLookupQuerySchema,
  gdsAcquireLockBodySchema,
  gdsCancelBookingBodySchema,
  gdsCreateBookingBodySchema,
  gdsTripsSearchQuerySchema,
} from '@/lib/validation';

describe('Phase 5 Unit: Subdomain Routing, Hashing & Strict Zod Schemas', () => {
  it('rewrites <operatorSlug>.<domain> and <operatorSlug>.localhost to /book/<operatorSlug>', () => {
    expect(extractOperatorSlugFromHost('srs-express.busos.in', 'busos.in')).toBe(
      'srs-express',
    );
    expect(extractOperatorSlugFromHost('srs-express.localhost:3000')).toBe(
      'srs-express',
    );
    expect(extractOperatorSlugFromHost('kpn-travels.example.com')).toBe(
      'kpn-travels',
    );

    expect(
      resolveSubdomainBookRewrite({
        host: 'srs-express.busos.in',
        pathname: '/',
        search: '',
        rootDomain: 'busos.in',
      }),
    ).toEqual({
      operatorSlug: 'srs-express',
      rewritePath: '/book/srs-express',
    });

    expect(
      resolveSubdomainBookRewrite({
        host: 'srs-express.busos.in',
        pathname: '/ticket',
        search: '?pnr=BOS1234',
        rootDomain: 'busos.in',
      }),
    ).toEqual({
      operatorSlug: 'srs-express',
      rewritePath: '/book/srs-express/ticket?pnr=BOS1234',
    });
  });

  it('keeps localhost, root domains, reserved subdomains, APIs, and static assets untouched', () => {
    expect(extractOperatorSlugFromHost('localhost:3000')).toBeNull();
    expect(extractOperatorSlugFromHost('127.0.0.1:3000')).toBeNull();
    expect(extractOperatorSlugFromHost('busos.in', 'busos.in')).toBeNull();
    expect(extractOperatorSlugFromHost('www.busos.in', 'busos.in')).toBeNull();
    expect(extractOperatorSlugFromHost('app.busos.in', 'busos.in')).toBeNull();
    expect(extractOperatorSlugFromHost('busos-staging.vercel.app')).toBeNull();

    expect(
      resolveSubdomainBookRewrite({
        host: 'srs-express.busos.in',
        pathname: '/api/v1/gds/trips',
        rootDomain: 'busos.in',
      }),
    ).toBeNull();

    expect(
      resolveSubdomainBookRewrite({
        host: 'srs-express.busos.in',
        pathname: '/book/srs-express',
        rootDomain: 'busos.in',
      }),
    ).toBeNull();

    expect(
      resolveSubdomainBookRewrite({
        host: 'srs-express.busos.in',
        pathname: '/dashboard/gds',
        rootDomain: 'busos.in',
      }),
    ).toBeNull();
  });

  it('hashes API keys deterministically and canonicalizes idempotency request payloads', () => {
    const hash = hashGdsApiKey('busos_gds_live_sample_secret');
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).toBe(hashGdsApiKey('busos_gds_live_sample_secret'));

    const h1 = computeIdempotencyRequestHash('POST', '/api/v1/gds/bookings', {
      trip_id: '11111111-1111-4111-8111-111111111111',
      from_stop_index: 0,
      to_stop_index: 2,
      passengers: [{ seat_code: 'L1', name: 'Asha' }],
    });
    const h2 = computeIdempotencyRequestHash('POST', '/api/v1/gds/bookings', {
      passengers: [{ name: 'Asha', seat_code: 'L1' }],
      to_stop_index: 2,
      from_stop_index: 0,
      trip_id: '11111111-1111-4111-8111-111111111111',
    });
    const h3 = computeIdempotencyRequestHash('POST', '/api/v1/gds/bookings', {
      trip_id: '11111111-1111-4111-8111-111111111111',
      from_stop_index: 0,
      to_stop_index: 2,
      passengers: [{ seat_code: 'L2', name: 'Asha' }],
    });

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it('enforces strict Zod validation on GDS v1 and D2C payloads', () => {
    expect(
      gdsTripsSearchQuerySchema.safeParse({
        from: 'Bengaluru',
        to: 'Bengaluru',
        date: '2026-12-09',
      }).success,
    ).toBe(false);

    expect(
      gdsAcquireLockBodySchema.safeParse({
        seat_codes: ['L1', 'L1'],
        from_stop_index: 0,
        to_stop_index: 2,
      }).success,
    ).toBe(false);

    expect(
      gdsAcquireLockBodySchema.safeParse({
        seat_codes: ['L1'],
        from_stop_index: 0,
        to_stop_index: 2,
        unexpected_field: true,
      }).success,
    ).toBe(false);

    expect(
      gdsCreateBookingBodySchema.safeParse({
        trip_id: '11111111-1111-4111-8111-111111111111',
        from_stop_index: 2,
        to_stop_index: 1,
        passengers: [
          {
            seat_code: 'L1',
            name: 'Riya',
            age: 25,
            gender: 'FEMALE',
            phone: '9880012345',
            boarding_point: 'Main Stand',
            dropping_point: 'Drop Stand',
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      gdsCancelBookingBodySchema.safeParse({
        seat_codes: ['L1'],
        reason: 'Requested by passenger',
      }).success,
    ).toBe(true);

    expect(
      d2cConfirmBookingRequestSchema.safeParse({
        tripId: '11111111-1111-4111-8111-111111111111',
        fromStopIndex: 0,
        toStopIndex: 2,
        paymentMode: 'UPI',
        passengers: [
          {
            seatCode: 'L1',
            name: 'Riya',
            age: 25,
            gender: 'FEMALE',
            phone: '9880012345',
            boardingPoint: 'Main Stand',
            droppingPoint: 'Drop Stand',
          },
        ],
        lockIds: [],
      }).success,
    ).toBe(false);

    expect(
      d2cTicketLookupQuerySchema.safeParse({
        pnr: 'BOS1234',
        phone: '123',
      }).success,
    ).toBe(false);
  });
});
