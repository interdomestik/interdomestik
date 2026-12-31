import { randomUUID } from 'node:crypto';

import type { TenantTransaction } from '@interdomestik/database';
import { officeAgentContactRequests as requests } from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { enqueueOfficeAgentContactNotification } from '@interdomestik/domain-communications/notification-deliveries';
import { and, eq } from 'drizzle-orm';

import {
  readActiveAttribution,
  resolveContactActor,
  resolveOfficeCase,
  type ContactActor,
} from './authority';
import {
  contactRequestSchema,
  deniedContact,
  deniedContactContext,
  type RequestAgentContactInput,
} from './contracts';
import { runContactTransaction, writeContactAudit } from './transaction';

type RequestIdentity = {
  memberId: string;
  officeBranchId: string;
  attributionId: string;
  agentId: string;
};

async function lookupReplay(
  tx: TenantTransaction,
  actor: ContactActor,
  createKey: string,
  identity: RequestIdentity
) {
  // db-access-guard: tenant-scoped -- reason: replay is scoped to the current tenant and requesting principal.
  const [row] = await tx
    .select({
      id: requests.id,
      memberId: requests.memberId,
      officeBranchId: requests.officeBranchId,
      attributionId: requests.attributionId,
      agentId: requests.agentId,
    })
    .from(requests)
    .where(
      withTenant(
        actor.tenantId,
        requests.tenantId,
        and(eq(requests.requestedByUserId, actor.userId), eq(requests.createKey, createKey))
      )
    );
  if (!row) return deniedContactContext;
  if (
    row.memberId !== identity.memberId ||
    row.officeBranchId !== identity.officeBranchId ||
    row.attributionId !== identity.attributionId ||
    row.agentId !== identity.agentId
  )
    return deniedContactContext;
  return { success: true, requestId: row.id } as const;
}

export async function requestAgentContact(
  authority: TenantAuthority,
  input: RequestAgentContactInput
) {
  const parsed = contactRequestSchema.safeParse(input);
  const actor = resolveContactActor(authority, 'office');
  if (!parsed.success || !actor) return deniedContact;
  const { caseId, createKey } = parsed.data;
  return runContactTransaction(
    authority,
    async tx => {
      const office = await resolveOfficeCase(tx, actor, caseId, 'no key update');
      if (!office) return deniedContact;
      const attribution = await readActiveAttribution(tx, actor.tenantId, office.memberId, true);
      if (!attribution) return deniedContactContext;

      const id = randomUUID();
      const agentNoticeId = randomUUID();
      const identity = {
        memberId: office.memberId,
        officeBranchId: office.branchId,
        attributionId: attribution.id,
        agentId: attribution.agentId,
      };
      // db-access-guard: tenant-scoped -- reason: the locked case and current attribution provide all identity columns.
      const [inserted] = await tx
        .insert(requests)
        .values({
          id,
          createKey,
          agentNoticeId,
          officeNoticeId: randomUUID(),
          tenantId: actor.tenantId,
          requestedByUserId: actor.userId,
          memberId: identity.memberId,
          officeBranchId: identity.officeBranchId,
          attributionId: identity.attributionId,
          agentId: identity.agentId,
        })
        .onConflictDoNothing({
          target: [requests.tenantId, requests.requestedByUserId, requests.createKey],
        })
        .returning({ id: requests.id });
      if (!inserted) return lookupReplay(tx, actor, createKey, identity);

      await writeContactAudit(tx, actor, id, { action: 'office_agent_contact_requested' });
      await enqueueOfficeAgentContactNotification(tx, {
        type: 'office_agent_contact_requested',
        tenantId: actor.tenantId,
        userId: attribution.agentId,
        id: agentNoticeId,
      });
      return { success: true, requestId: inserted.id } as const;
    },
    true
  );
}
