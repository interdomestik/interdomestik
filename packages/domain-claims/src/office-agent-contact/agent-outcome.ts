import { officeAgentContactRequests as requests } from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { enqueueOfficeAgentContactNotification } from '@interdomestik/domain-communications/notification-deliveries';
import { and, eq, isNull } from 'drizzle-orm';

import { actorStillCurrent, readActiveAttribution, resolveContactActor } from './authority';
import {
  contactOutcomeSchema,
  decideOutcome,
  deniedContact,
  type RecordAgentContactOutcomeInput,
} from './contracts';
import { resolveContactOfficeRecipient } from './office-recipient';
import { runContactTransaction, writeContactAudit } from './transaction';

export async function recordAgentContactOutcome(
  authority: TenantAuthority,
  input: RecordAgentContactOutcomeInput
) {
  const parsed = contactOutcomeSchema.safeParse(input);
  const actor = resolveContactActor(authority, 'agent');
  if (!parsed.success || !actor) return deniedContact;
  const { requestId, outcome, note } = parsed.data;
  const scope = withTenant(
    actor.tenantId,
    requests.tenantId,
    and(eq(requests.id, requestId), eq(requests.agentId, actor.userId))
  );
  return runContactTransaction(
    authority,
    async tx => {
      // db-access-guard: tenant-scoped -- reason: find only this agent's visible request before locking its attribution.
      const [locator] = await tx
        .select({ memberId: requests.memberId })
        .from(requests)
        .where(scope);
      if (!locator) return deniedContact;
      const attribution = await readActiveAttribution(tx, actor.tenantId, locator.memberId, true);
      if (
        !attribution ||
        attribution.agentId !== actor.userId ||
        !(await actorStillCurrent(tx, actor, true))
      ) {
        return deniedContact;
      }

      const exact = and(scope, eq(requests.attributionId, attribution.id));
      // A terminal row remains readable for idempotent replay. RLS denies update locks on it.
      // db-access-guard: tenant-scoped -- reason: exact request, agent, tenant and currently locked attribution.
      const [current] = await tx.select().from(requests).where(exact);
      if (
        !current ||
        (current.outcome !== null &&
          current.outcome !== 'contacted' &&
          current.outcome !== 'not_found')
      ) {
        return deniedContact;
      }
      const action = decideOutcome(
        { outcome: current.outcome, note: current.outcomeNote },
        { outcome, note }
      );
      if (action === 'denied') return deniedContact;
      if (action === 'replay') return { success: true, requestId } as const;

      // db-access-guard: tenant-scoped -- reason: compare and set an open request on the locked attribution.
      const [updated] = await tx
        .update(requests)
        .set({ outcome, outcomeNote: note, completedAt: new Date() })
        .where(and(exact, isNull(requests.outcome)))
        .returning({ id: requests.id });
      if (!updated) return deniedContact;

      const recipientId = await resolveContactOfficeRecipient(tx, current);
      await writeContactAudit(tx, actor, requestId, {
        action: 'office_agent_contact_outcome_recorded',
        outcome,
        skippedNotification: recipientId ? undefined : 'no_eligible_office_recipient',
      });
      if (recipientId) {
        await enqueueOfficeAgentContactNotification(tx, {
          id: current.officeNoticeId,
          tenantId: actor.tenantId,
          userId: recipientId,
          type: 'office_agent_contact_outcome_recorded',
        });
      }
      return { success: true, requestId } as const;
    },
    true
  );
}
