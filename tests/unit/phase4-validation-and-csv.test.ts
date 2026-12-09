import { describe, expect, it } from 'vitest';
import { formatLedgerStatementCsv, type AgentSummaryRecord } from '@/lib/services/agents';
import {
  isCounterPosRole,
  isCrewAccessRole,
  isOperatorManagerRole,
} from '@/lib/tenant/agent-session';
import {
  adjustAgentWalletSchema,
  agentConfirmBookingRequestSchema,
  agentLedgerQuerySchema,
  createAgentSchema,
  crewBoardingToggleSchema,
  updateAgentSchema,
} from '@/lib/validation';

describe('Phase 4 Validation Schemas, Role Helpers & CSV Export', () => {
  const validUuid = '11111111-1111-4111-8111-111111111111';
  const validUuid2 = '22222222-2222-4222-8222-222222222222';

  it('validates B2B agent creation, updates, wallet adjustments, and ledger filters', () => {
    expect(
      createAgentSchema.safeParse({
        fullName: 'RedBus Partner',
        phone: '9880011223',
        creditLimit: 5000,
        commissionPct: 10,
        isActive: true,
        initialDeposit: 2500,
        initialReferenceId: 'UTR-1001',
      }).success,
    ).toBe(true);

    expect(
      createAgentSchema.safeParse({
        fullName: 'Bad Commission',
        phone: '9880011223',
        creditLimit: 5000,
        commissionPct: 120,
      }).success,
    ).toBe(false);

    expect(updateAgentSchema.safeParse({}).success).toBe(false);
    expect(
      updateAgentSchema.safeParse({ creditLimit: 10000, isActive: false }).success,
    ).toBe(true);

    expect(
      adjustAgentWalletSchema.safeParse({
        type: 'CREDIT',
        amount: 2000,
        referenceId: 'UTR-998811',
        description: 'NEFT wallet recharge',
      }).success,
    ).toBe(true);

    expect(
      adjustAgentWalletSchema.safeParse({
        type: 'DEBIT',
        amount: -10,
        referenceId: 'REF',
        description: 'Invalid negative',
      }).success,
    ).toBe(false);

    expect(
      agentLedgerQuerySchema.safeParse({
        fromDate: '2026-12-10',
        toDate: '2026-12-01',
      }).success,
    ).toBe(false);

    expect(
      agentLedgerQuerySchema.safeParse({
        fromDate: '2026-12-01',
        toDate: '2026-12-10',
        type: 'CREDIT',
      }).success,
    ).toBe(true);
  });

  it('validates agent booking and crew boarding toggle payloads', () => {
    expect(
      agentConfirmBookingRequestSchema.safeParse({
        tripId: validUuid,
        fromStopIndex: 0,
        toStopIndex: 2,
        passengers: [
          {
            seatCode: 'L1',
            name: 'Priya Nair',
            age: 26,
            gender: 'FEMALE',
            phone: '9880011223',
            boardingPoint: 'Majestic',
            droppingPoint: 'Anantapur',
          },
        ],
      }).success,
    ).toBe(true);

    expect(
      crewBoardingToggleSchema.safeParse({
        passengerId: validUuid2,
        isBoarded: true,
      }).success,
    ).toBe(true);
  });

  it('enforces role permission boundaries cleanly', () => {
    expect(isOperatorManagerRole('OPERATOR_ADMIN')).toBe(true);
    expect(isOperatorManagerRole('BRANCH_MANAGER')).toBe(true);
    expect(isOperatorManagerRole('AGENT')).toBe(false);
    expect(isOperatorManagerRole('CREW')).toBe(false);

    expect(isCrewAccessRole('CREW')).toBe(true);
    expect(isCrewAccessRole('OPERATOR_ADMIN')).toBe(true);
    expect(isCrewAccessRole('AGENT')).toBe(false);

    expect(isCounterPosRole('COUNTER_CLERK')).toBe(true);
    expect(isCounterPosRole('AGENT')).toBe(false);
    expect(isCounterPosRole('CREW')).toBe(false);
  });

  it('exports RFC-4180 CSV with formula-injection neutralization and exact amounts', () => {
    const agent: AgentSummaryRecord = {
      id: validUuid,
      operatorId: validUuid2,
      fullName: 'Deccan "Express" Travels',
      phone: '9880011223',
      walletBalance: '4500.00',
      creditLimit: '2000.00',
      availableCredit: '6500.00',
      commissionPct: '10.00',
      isActive: true,
      totalBookings: 1,
      totalRecharges: '5000.00',
      totalDebits: '500.00',
      totalCredits: '5000.00',
      lastLedgerAt: new Date('2026-12-08T10:00:00Z'),
      createdAt: new Date('2026-12-01T10:00:00Z'),
    };

    const csv = formatLedgerStatementCsv(agent, [
      {
        id: validUuid,
        operatorId: validUuid2,
        userId: validUuid,
        bookingId: validUuid2,
        bookingPnr: 'BOS1234567',
        bookingStatus: 'CONFIRMED',
        tripId: validUuid,
        travelDate: '2026-12-09',
        routeName: 'Bengaluru -> Hyderabad',
        referenceId: 'BOS1234567:BOOKING',
        type: 'DEBIT',
        amount: '570.00',
        balanceAfter: '4430.00',
        description: '=SUM(A1:A2) potential formula note',
        createdAt: new Date('2026-12-08T10:05:00Z'),
      },
    ]);

    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('"Timestamp (ISO)","Agent Name","Type"');
    expect(lines[1]).toContain('"Deccan ""Express"" Travels"');
    expect(lines[1]).toContain('"BOS1234567"');
    expect(lines[1]).toContain('"570.00"');
    expect(lines[1]).toContain('"4430.00"');
    expect(lines[1]).toContain('"\'=SUM(A1:A2) potential formula note"');
  });
});
