import { crmActivities, crmLeads, crmTasks } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { CRM_LEAD_FOLLOW_UP_ACTIVITY_TYPE } from '@interdomestik/domain-crm/dashboards';
import { and, eq, gt, inArray, isNull, lte, max, min, notInArray, or, sql } from 'drizzle-orm';

export function readAgentHomeCrmContact(authority: TenantAuthority, now = new Date()) {
  const { principal, tenantId } = readTenantAuthority(authority);
  if (principal?.role !== 'agent' || !principal.branchId) {
    throw new Error('Agent contact read requires agent branch scope');
  }
  const { userId: agentId, branchId } = principal;

  return withTenantAuthority(authority, async tx => {
    const activityScope = and(
      eq(crmActivities.tenantId, tenantId),
      eq(crmActivities.agentId, agentId),
      eq(crmActivities.branchId, branchId)
    );
    const lastNote = tx
      .select({
        leadId: crmActivities.leadId,
        at: max(crmActivities.occurredAt).as('last_note_at'),
      })
      .from(crmActivities)
      .where(
        and(
          activityScope,
          inArray(crmActivities.type, ['call', 'email', 'meeting', 'note', 'other']),
          isNull(crmActivities.scheduledAt),
          lte(crmActivities.occurredAt, now)
        )
      )
      .groupBy(crmActivities.leadId)
      .as('last_note');

    // A conversation at or after the deadline clears that prompt on the home only.
    const legacyDue = tx
      .select({ at: min(crmActivities.scheduledAt) })
      .from(crmActivities)
      .where(
        and(
          activityScope,
          eq(crmActivities.leadId, crmLeads.id),
          eq(crmActivities.type, CRM_LEAD_FOLLOW_UP_ACTIVITY_TYPE),
          isNull(crmActivities.completedAt),
          lte(crmActivities.scheduledAt, now),
          or(isNull(lastNote.at), gt(crmActivities.scheduledAt, lastNote.at))
        )
      );
    const taskDeadline = sql`timezone('UTC', ${crmTasks.dueAt})`;
    const taskDue = tx
      .select({ at: min(taskDeadline) })
      .from(crmTasks)
      .where(
        and(
          eq(crmTasks.tenantId, tenantId),
          eq(crmTasks.branchId, branchId),
          eq(crmTasks.subjectKind, 'lead'),
          eq(crmTasks.subjectId, crmLeads.id),
          eq(crmTasks.createReasonCode, CRM_LEAD_FOLLOW_UP_ACTIVITY_TYPE),
          eq(crmTasks.assignedKind, 'actor'),
          eq(crmTasks.assignedActorId, agentId),
          inArray(crmTasks.status, ['pending', 'in_progress']),
          lte(crmTasks.dueAt, now),
          or(isNull(lastNote.at), gt(taskDeadline, lastNote.at))
        )
      );

    // db-access-guard: tenant-scoped -- reason: home selects one open CRM lead within its verified tenant, agent and branch, with identically scoped activity and task clocks
    const [contact] = await tx
      .select({
        leadId: crmLeads.id,
        fullName: crmLeads.fullName,
        companyName: crmLeads.companyName,
        tenantId: crmLeads.tenantId,
        branchId: crmLeads.branchId,
        agentId: crmLeads.agentId,
      })
      .from(crmLeads)
      .leftJoin(lastNote, eq(lastNote.leadId, crmLeads.id))
      .where(
        and(
          eq(crmLeads.tenantId, tenantId),
          eq(crmLeads.agentId, agentId),
          eq(crmLeads.branchId, branchId),
          notInArray(crmLeads.stage, ['won', 'lost'])
        )
      )
      .orderBy(
        sql`least((${legacyDue}), (${taskDue})) asc nulls last`,
        sql`coalesce(${lastNote.at}, ${crmLeads.createdAt}) asc nulls first`,
        crmLeads.id
      )
      .limit(1);
    return contact ?? null;
  });
}
