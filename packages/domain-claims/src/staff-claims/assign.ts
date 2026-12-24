import { enqueueClaimAssignedNotification } from '@interdomestik/domain-communications/notification-deliveries';
import { reportServerError } from '@interdomestik/domain-communications/server-error';
import { and, auditLog, claims, eq, user, type TenantTransaction } from '@interdomestik/database';
import { claimStatusFromLifecycleFields } from '@interdomestik/database/claim-lifecycle';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';
import { isNull } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { z } from 'zod';

import { LIFECYCLE_CLOSED_STATUSES } from '../claims/lifecycle-read-sql';
import { resolveClaimStatusActor, type ClaimStatusActor } from '../claims/status-actor';
import { assignClaimSchema } from '../validators/claims';
import { buildStaffCaseChangeWhere } from './scope';

export const changeClaimAssignmentInputSchema = z.strictObject({
  claimId: z.string().min(1).max(128),
  staffId: assignClaimSchema.shape.staffId.optional(),
});

type AssignmentError =
  | 'forbidden_role'
  | 'invalid_input'
  | 'not_found'
  | 'draft'
  | 'terminal'
  | 'target_denied'
  | 'conflict'
  | 'transaction_failed';

type AssignmentSnapshot = {
  id: string;
  staffId: string | null;
  assignedAt: Date | null;
  assignedById: string | null;
};

export type ChangeClaimAssignmentResult =
  | { ok: true; changed: boolean; assignment: AssignmentSnapshot }
  | { ok: false; code: AssignmentError };

class AssignmentConflict extends Error {}

async function lockAssignableTarget(
  tx: TenantTransaction,
  actor: ClaimStatusActor,
  targetId: string
) {
  // db-access-guard: tenant-scoped -- reason: tenant comes from the assignment authority.
  const [target] = await tx
    .select({ id: user.id })
    .from(user)
    .where(
      withTenant(
        actor.tenantId,
        user.tenantId,
        and(
          eq(user.id, targetId),
          eq(user.role, 'staff'),
          actor.kind === 'staff' && actor.branchId !== null && targetId !== actor.id
            ? eq(user.branchId, actor.branchId)
            : undefined
        )
      )
    )
    .for('share');
  return target;
}

/** Writes the assignment audit row and returns its id, which keys the assignee's notice. */
async function recordAssignmentAudit(
  tx: TenantTransaction,
  actor: ClaimStatusActor,
  claim: Pick<typeof claims.$inferSelect, 'id' | 'staffId' | 'claimNumber'>,
  staffId: string | null,
  now: Date,
  requestHeaders?: Headers
) {
  const staffAction = staffId === null ? 'claim.unassigned' : 'claim.assigned';
  const adminAction = staffId === null ? 'unassign_owner' : 'assign_owner';
  const metadata =
    actor.kind === 'staff'
      ? {
          previousStaffId: claim.staffId,
          newStaffId: staffId,
          ip:
            requestHeaders?.get('x-forwarded-for')?.split(',')[0]?.trim() ||
            requestHeaders?.get('x-real-ip') ||
            undefined,
          userAgent: requestHeaders?.get('user-agent') || undefined,
        }
      : {
          previousStaffId: claim.staffId,
          claimNumber: claim.claimNumber,
          ...(staffId === null ? {} : { newStaffId: staffId }),
        };

  const id = nanoid();
  // db-access-guard: tenant-scoped -- reason: the assignment audit commits with the scoped update.
  await tx.insert(auditLog).values({
    id,
    tenantId: actor.tenantId,
    actorId: actor.id,
    actorRole: actor.kind === 'staff' ? 'staff' : actor.role,
    action: actor.kind === 'staff' ? staffAction : adminAction,
    entityType: 'claim',
    entityId: claim.id,
    metadata,
    createdAt: now,
  });
  return id;
}

/** A closed case keeps its assignment for every role; only the admin path also refuses a draft. */
function findAssignmentDenial(
  actor: ClaimStatusActor,
  claim: Parameters<typeof claimStatusFromLifecycleFields>[0],
  staffId: string | null
): 'terminal' | 'draft' | null {
  const status = claimStatusFromLifecycleFields(claim);
  if (LIFECYCLE_CLOSED_STATUSES.includes(status)) return 'terminal';
  if (actor.kind === 'admin' && staffId !== null && status === 'draft') return 'draft';
  return null;
}

async function assignInTransaction(
  tx: TenantTransaction,
  actor: ClaimStatusActor,
  claimId: string,
  staffId: string | null,
  requestHeaders?: Headers
): Promise<ChangeClaimAssignmentResult> {
  const tenantId = actor.tenantId;
  // Order #112.5b: staff change an assignment only on an unassigned case or their own; a colleague's
  // case reads as not found (the scope is in the locked read, so a reassignment that commits first
  // is seen and refused). The office lead (admin) keeps any case of the tenant.
  const claimScope =
    actor.kind === 'staff'
      ? buildStaffCaseChangeWhere(
          { tenantId, claimId, userId: actor.id, branchId: actor.branchId },
          'assignee_or_unassigned'
        )
      : withTenant(tenantId, claims.tenantId, eq(claims.id, claimId));
  // db-access-guard: tenant-scoped -- reason: scoped claim lock uses the actor's validated tenant.
  const [claim] = await tx.select().from(claims).where(claimScope).for('no key update');
  if (!claim) return { ok: false, code: 'not_found' };

  // Judged on the locked row, so a close that commits first is seen and refused.
  const denial = findAssignmentDenial(actor, claim, staffId);
  if (denial) return { ok: false, code: denial };

  if (claim.staffId === staffId && (actor.kind === 'staff' || staffId === null)) {
    return {
      ok: true,
      changed: false,
      assignment: {
        id: claim.id,
        staffId,
        assignedAt: claim.assignedAt,
        assignedById: claim.assignedById,
      },
    };
  }
  if (staffId !== null && !(await lockAssignableTarget(tx, actor, staffId))) {
    return { ok: false, code: 'target_denied' };
  }

  const now = new Date();
  // db-access-guard: tenant-scoped -- reason: the update repeats the scoped lock and lifecycle snapshot.
  const [assignment] = await tx
    .update(claims)
    .set({
      staffId,
      assignedAt: staffId === null ? null : now,
      assignedById: staffId === null ? null : actor.id,
      updatedAt: now,
    })
    .where(
      and(
        claimScope,
        claim.staffId === null ? isNull(claims.staffId) : eq(claims.staffId, claim.staffId),
        eq(claims.caseLifecycleState, claim.caseLifecycleState),
        eq(claims.recoveryLifecycleState, claim.recoveryLifecycleState)
      )
    )
    .returning({
      id: claims.id,
      staffId: claims.staffId,
      assignedAt: claims.assignedAt,
      assignedById: claims.assignedById,
    });
  if (!assignment) throw new AssignmentConflict();

  const auditId = await recordAssignmentAudit(tx, actor, claim, staffId, now, requestHeaders);
  // A new assignee other than the actor learns of the case in the same transaction.
  if (staffId !== null && staffId !== claim.staffId && staffId !== actor.id) {
    await enqueueClaimAssignedNotification(tx, {
      tenantId,
      claimId: claim.id,
      claimTitle: claim.title,
      staffId,
      assignmentAuditId: auditId,
    });
  }
  return { ok: true, changed: true, assignment };
}

export async function changeClaimAssignment(
  authority: TenantAuthority,
  input: unknown,
  meta: { requestHeaders?: Headers } = {}
): Promise<ChangeClaimAssignmentResult> {
  let actor: ClaimStatusActor | null;
  try {
    actor = resolveClaimStatusActor(authority);
  } catch {
    return { ok: false, code: 'forbidden_role' };
  }
  if (!actor) return { ok: false, code: 'forbidden_role' };

  const parsed = changeClaimAssignmentInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid_input' };

  let { staffId } = parsed.data;
  if (actor.kind === 'admin') {
    if (staffId === undefined) return { ok: false, code: 'invalid_input' };
    staffId = staffId?.trim() ?? null;
    if (staffId === '' || staffId === actor.id) return { ok: false, code: 'target_denied' };
  }
  const targetId = staffId === undefined ? actor.id : staffId;
  try {
    return await withTenantAuthority(authority, tx =>
      assignInTransaction(tx, actor, parsed.data.claimId, targetId, meta.requestHeaders)
    );
  } catch (error) {
    if (error instanceof AssignmentConflict) return { ok: false, code: 'conflict' };
    reportServerError('Claim assignment transaction failed', error);
    return { ok: false, code: 'transaction_failed' };
  }
}
