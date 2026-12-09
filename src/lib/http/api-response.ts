import { NextResponse } from 'next/server';
import { BusOSError, ValidationError } from '@/lib/engine/errors';
import type { AgentPortalSessionState } from '@/lib/tenant/agent-session';
import type { TenantSessionState } from '@/lib/tenant/session';

export type ActionResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: string;
      code?: string;
      issues?: unknown[];
    };

export function toActionError(err: unknown): {
  ok: false;
  error: string;
  code?: string;
  issues?: unknown[];
} {
  if (err instanceof ValidationError) {
    return {
      ok: false,
      error: err.message,
      code: err.code,
      issues: Array.isArray(err.details?.issues) ? err.details.issues : undefined,
    };
  }
  if (err instanceof BusOSError) {
    return {
      ok: false,
      error: err.message,
      code: err.code,
    };
  }
  return {
    ok: false,
    error: err instanceof Error ? err.message : 'Unexpected server error',
  };
}

export function sessionErrorResponse(session: Exclude<TenantSessionState, { status: 'ready' }>) {
  if (session.status === 'db_unconfigured') {
    return NextResponse.json(
      { error: 'DATABASE_URL is not configured on the server', code: 'DB_UNCONFIGURED' },
      { status: 503 },
    );
  }
  if (session.status === 'db_error') {
    return NextResponse.json(
      { error: session.errorMessage, code: 'DB_ERROR' },
      { status: 503 },
    );
  }
  if (session.status === 'no_operators') {
    return NextResponse.json(
      { error: 'No active operator tenant exists yet', code: 'NO_OPERATORS' },
      { status: 404 },
    );
  }
  return NextResponse.json(
    { error: 'Authentication required', code: 'UNAUTHENTICATED' },
    { status: 401 },
  );
}

export function agentSessionErrorResponse(
  session: Exclude<AgentPortalSessionState, { status: 'ready' }>,
) {
  if (session.status === 'no_agents') {
    return NextResponse.json(
      {
        error: 'No active B2B agent accounts exist for this operator yet',
        code: 'NO_ACTIVE_AGENTS',
      },
      { status: 404 },
    );
  }
  if (session.status === 'forbidden') {
    return NextResponse.json(
      { error: session.reason, code: 'FORBIDDEN_ROLE' },
      { status: 403 },
    );
  }
  return sessionErrorResponse(session);
}

export function apiErrorResponse(err: unknown) {
  if (err instanceof ValidationError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
        issues: err.details?.issues ?? [],
      },
      { status: 400 },
    );
  }
  if (err instanceof BusOSError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
        details: err.details,
      },
      { status: err.statusCode },
    );
  }
  return NextResponse.json(
    {
      error: err instanceof Error ? err.message : 'Unexpected internal error',
      code: 'INTERNAL_ERROR',
    },
    { status: 500 },
  );
}
