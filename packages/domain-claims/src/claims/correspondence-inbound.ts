import { randomUUID } from 'node:crypto';
import {
  and,
  claimCorrespondence,
  claimCorrespondenceReceivedSeals,
  claimInboundUploadDecisions,
  claims,
  eq,
  inArray,
  sql,
  type TenantTransaction,
} from '@interdomestik/database';
import { insertClaimReceivedLinks } from '@interdomestik/database/claim-evidence-object-lock';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { z } from 'zod';
import {
  lockCaseForRegister,
  lockRegisterDocuments,
  normalizeRegisterInput,
  registerDecisionTime,
  registerFailure,
  registerForbidden,
  registerId,
  registerUuid,
  resolveRegisterWrite,
  retryRegisterDeadlock,
  type LockedRegister,
} from './case-register-access';
import {
  correspondenceInput,
  entryFields,
  findCorrelation,
  insertEntry,
  matchesEntry,
  occurredTooLate,
  type Entry,
} from './correspondence-entry';
import { readReceivedDocumentLinks } from './correspondence-links';
import { readInboundPilotCase } from './inbound-upload';
import { insertRegisterAudit } from './register-audit';
import type { ClaimsSession } from './types';

export const recordInboundCorrespondenceInputSchema = correspondenceInput.extend({
  inReplyToId: registerUuid.nullish(),
  receivedDocumentIds: z.array(registerId.max(128)).max(20).optional(),
});

type Inbound = z.infer<typeof recordInboundCorrespondenceInputSchema>;

export function hasUniqueReceivedDocumentIds({
  receivedDocumentIds = [],
}: Pick<Inbound, 'receivedDocumentIds'>): boolean {
  return new Set(receivedDocumentIds).size === receivedDocumentIds.length;
}

const inboundDecisionSchema = recordInboundCorrespondenceInputSchema.refine(
  hasUniqueReceivedDocumentIds
);

async function hasCurrentReceivedReplayScope({ tx, tenantId }: LockedRegister, claimId: string) {
  const [scope] = await tx
    .select({
      allowed: sql<boolean>`public.claim_inbound_staff_branch_allowed(${claims.tenantId}, ${claims.branchId})`,
    })
    .from(claims)
    .where(withTenant(tenantId, claims.tenantId, eq(claims.id, claimId)));
  return scope?.allowed === true;
}

async function replayEntry(context: LockedRegister, input: Inbound, row: Entry) {
  const { actorId, tx, tenantId } = context;
  const conflict = { ok: false, code: 'conflict' } as const;
  if (
    row.direction !== 'inbound' ||
    row.inReplyToId !== (input.inReplyToId ?? null) ||
    !matchesEntry(row, input, actorId)
  )
    return conflict;
  const links = await readReceivedDocumentLinks(tx, tenantId, input.claimId, [row.id]);
  if (links.length > 0 && !(await hasCurrentReceivedReplayScope(context, input.claimId))) {
    return registerForbidden;
  }
  const requested = new Set(input.receivedDocumentIds ?? []);
  if (links.length !== requested.size || !links.every(link => requested.has(link.documentId))) {
    return conflict;
  }
  return { ok: true, correspondenceId: row.id } as const;
}

async function canReply({ tx, tenantId }: LockedRegister, input: Inbound) {
  if (!input.inReplyToId) return true;
  const [parent] = await tx
    .select({ id: claimCorrespondence.id })
    .from(claimCorrespondence)
    .where(
      withTenant(
        tenantId,
        claimCorrespondence.tenantId,
        and(
          eq(claimCorrespondence.claimId, input.claimId),
          eq(claimCorrespondence.id, input.inReplyToId),
          eq(claimCorrespondence.direction, 'outbound')
        )
      )
    )
    .for('share');
  return Boolean(parent);
}

class ReceivedCorrelationConflict extends Error {}

async function lockReceivedDocuments(context: LockedRegister, claimId: string, ids: string[]) {
  const { tx, tenantId } = context;
  const checked = await lockRegisterDocuments(tx, tenantId, claimId, ids);
  if (!checked.ok || checked.documents.length === 0) return checked;
  const { documents } = checked;
  const approvals = await tx
    .select({
      id: claimInboundUploadDecisions.documentId,
      bucket: claimInboundUploadDecisions.bucket,
      filePath: claimInboundUploadDecisions.filePath,
    })
    .from(claimInboundUploadDecisions)
    .where(
      and(
        eq(claimInboundUploadDecisions.tenantId, tenantId),
        eq(claimInboundUploadDecisions.claimId, claimId),
        inArray(claimInboundUploadDecisions.documentId, ids)
      )
    );
  const byId = new Map(approvals.map(row => [row.id, row]));
  return documents.every(document => {
    const approval = byId.get(document.id);
    return approval?.bucket === document.bucket && approval.filePath === document.filePath;
  })
    ? checked
    : ({ ok: false, code: 'document_invalid' } as const);
}

async function recordInbound(context: LockedRegister, input: Inbound) {
  const existing = await findCorrelation(context, input);
  if (existing) return replayEntry(context, input, existing);
  if (!(await canReply(context, input))) return { ok: false, code: 'invalid' } as const;
  const decisionAt = await registerDecisionTime(context.tx);
  if (occurredTooLate(input.occurredAt, decisionAt)) return { ok: false, code: 'invalid' } as const;
  const { tx, tenantId } = context;
  const pilot = await readInboundPilotCase(tx, tenantId, input.claimId);
  if (input.receivedDocumentIds?.length && (!pilot?.enrolledAt || pilot.paused)) {
    return { ok: false, code: 'document_invalid' } as const;
  }
  const checked = await lockReceivedDocuments(
    context,
    input.claimId,
    input.receivedDocumentIds ?? []
  );
  if (!checked.ok) return checked;
  const { documents } = checked;
  const id = randomUUID();
  if (pilot?.enrolledAt) {
    await tx.insert(claimCorrespondenceReceivedSeals).values({
      tenantId,
      claimId: input.claimId,
      correspondenceId: id,
      documentCount: documents.length,
    });
  }
  const created = await insertEntry(context, {
    ...entryFields(input),
    id,
    direction: 'inbound',
    inReplyToId: input.inReplyToId ?? null,
    recordedByStaffId: context.actorId,
    tenantId: context.tenantId,
  });
  if (!created) throw new ReceivedCorrelationConflict();
  if (documents.length) {
    await insertClaimReceivedLinks(
      tx,
      documents.map(document => ({
        tenantId,
        claimId: input.claimId,
        correspondenceId: id,
        claimDocumentId: document.id,
      }))
    );
  }
  await insertRegisterAudit(context, {
    action: 'claim_correspondence.recorded',
    entityType: 'claim_correspondence',
    entityId: created.id,
    claimId: input.claimId,
    detail: { direction: 'inbound' },
  });
  return { ok: true, correspondenceId: created.id } as const;
}

export async function recordInboundCorrespondence(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  input: unknown
) {
  const access = resolveRegisterWrite(session, authority, input, inboundDecisionSchema);
  if (!access.ok) return access;
  const { tenantId, actor } = access;
  const data = normalizeRegisterInput(access.data);
  if (data.receivedDocumentIds?.length && actor.role !== 'staff') return registerForbidden;
  const write = async (tx: TenantTransaction) => {
    if (!(await lockCaseForRegister(tx, tenantId, data.claimId, actor))) return registerForbidden;
    return recordInbound({ tx, tenantId, actorId: actor.userId, actorRole: actor.role }, data);
  };
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await withPrincipalTenantContext(access.authority, write);
    } catch (error) {
      if (error instanceof ReceivedCorrelationConflict) {
        if (attempt !== 1) return { ok: false, code: 'conflict' } as const;
      } else if (!retryRegisterDeadlock(error, attempt)) {
        return registerFailure(error);
      }
    }
  }
}
