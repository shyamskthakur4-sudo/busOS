import { cookies } from 'next/headers';
import { cache } from 'react';
import type { UserRole } from '@/lib/engine/types';
import {
  getAgentSummaryById,
  listAgentsWithSummary,
  type AgentSummaryRecord,
} from '@/lib/services/agents';
import {
  resolveTenantSession,
  type TenantSessionState,
} from '@/lib/tenant/session';
import { uuidSchema } from '@/lib/validation';

export const ACTIVE_AGENT_COOKIE = 'busos_agent_id';

export function isOperatorManagerRole(role: UserRole): boolean {
  return (
    role === 'SUPER_ADMIN' ||
    role === 'OPERATOR_ADMIN' ||
    role === 'BRANCH_MANAGER'
  );
}

export function isCrewAccessRole(role: UserRole): boolean {
  return role !== 'AGENT';
}

export function isCounterPosRole(role: UserRole): boolean {
  return (
    role === 'SUPER_ADMIN' ||
    role === 'OPERATOR_ADMIN' ||
    role === 'BRANCH_MANAGER' ||
    role === 'COUNTER_CLERK'
  );
}

export type AgentPortalSessionState =
  | {
      status: 'ready';
      tenant: Extract<TenantSessionState, { status: 'ready' }>;
      agent: AgentSummaryRecord;
      availableAgents: AgentSummaryRecord[];
      canSwitchAgent: boolean;
    }
  | {
      status: 'no_agents';
      tenant: Extract<TenantSessionState, { status: 'ready' }>;
    }
  | {
      status: 'forbidden';
      reason: string;
    }
  | Exclude<TenantSessionState, { status: 'ready' }>;

/**
 * Resolves the active B2B Agent session for `/agent/*` pages and `/api/agent/*` endpoints:
 * - Authenticated `AGENT` users are strictly locked to their own `user_id` + `operator_id`.
 * - `OPERATOR_ADMIN` / `BRANCH_MANAGER` / `SUPER_ADMIN` can switch between active B2B
 *   agents of the current operator via the `busos_agent_id` cookie.
 */
export const resolveAgentPortalSession = cache(
  async (): Promise<AgentPortalSessionState> => {
    const tenant = await resolveTenantSession();
    if (tenant.status !== 'ready') {
      return tenant;
    }

    if (tenant.userRole === 'AGENT') {
      const ownAgent = await getAgentSummaryById({
        operatorId: tenant.operatorId,
        agentId: tenant.userId,
        userId: tenant.userId,
        userRole: 'AGENT',
      });
      if (!ownAgent || !ownAgent.isActive) {
        return {
          status: 'forbidden',
          reason:
            'Your B2B agent account is inactive or not registered under this operator.',
        };
      }
      return {
        status: 'ready',
        tenant,
        agent: ownAgent,
        availableAgents: [ownAgent],
        canSwitchAgent: false,
      };
    }

    if (!isOperatorManagerRole(tenant.userRole)) {
      return {
        status: 'forbidden',
        reason: 'Your active role does not have access to the B2B Agent Portal.',
      };
    }

    const availableAgents = await listAgentsWithSummary({
      operatorId: tenant.operatorId,
      onlyActive: true,
      userId: tenant.userId,
      userRole: tenant.userRole,
    });

    if (availableAgents.length === 0) {
      return { status: 'no_agents', tenant };
    }

    const cookieStore = await cookies();
    const rawCookieAgentId = cookieStore.get(ACTIVE_AGENT_COOKIE)?.value;
    const parsedCookieId = uuidSchema.safeParse(rawCookieAgentId);
    const matched =
      (parsedCookieId.success
        ? availableAgents.find((a) => a.id === parsedCookieId.data)
        : undefined) ?? availableAgents[0];

    return {
      status: 'ready',
      tenant,
      agent: matched,
      availableAgents,
      canSwitchAgent: true,
    };
  },
);
