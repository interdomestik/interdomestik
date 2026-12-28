import {
  and,
  claimCorrespondenceDocuments,
  claimCorrespondenceDispatchProofs,
  eq,
  type TenantTransaction,
} from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import { randomUUID } from 'node:crypto';
import { withTenant } from '@interdomestik/database/tenant-security';
import { z } from 'zod';
import {
  lockCaseForRegister,
  lockRegisterDocuments,
  normalizeRegisterInput,
  registerDecisionTime,
  registerFailure,
  registerForbidden,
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
import {
  lockRecipientProofCase,
  readDispatchProof,
  recipientProofFailure,
  resolveRecipientProofActor,
} from './correspondence-recipient-proof';
import { recipientProofInput } from './correspondence-recipient-proof-input';
import {
  lockOutboundAuthorities,
  outboundAuthorityFields,
  outboundAuthoritiesAreValid,
  outboundSharingIsAttested,
} from './outward-action-requirements';
import { insertRegisterAudit } from './register-audit';
import type { ClaimsSession } from './types';

export {
  setCorrespondenceFollowUp,
  setCorrespondenceFollowUpInputSchema,
} from './correspondence-follow-up';
export {
  hasUniqueReceivedDocumentIds,
  recordInboundCorrespondence,
  recordInboundCorrespondenceInputSchema,
} from './correspondence-inbound';

export {
  correctCorrespondenceObservation,
  readCorrespondenceRecipientProof,
  recordCorrespondenceObservation,
} from './correspondence-recipient-proof';
export {
  correctCorrespondenceObservationInputSchema,
  recordCorrespondenceObservationInputSchema,
} from './correspondence-recipient-proof-input';

export const recordOutboundCorrespondenceInputSchema = correspondenceInput.extend(
  outboundAuthorityFields.shape
);
const outboundDecisionSchema =
  recordOutboundCorrespondenceInputSchema.refine(outboundSharingIsAttested);
export const recordOutboundCorrespondenceWithProofInputSchema =
  recordOutboundCorrespondenceInputSchema
    .extend({ recipientProof: recipientProofInput })
    .strict()
    .refine(outboundSharingIsAttested);

type Outbound = z.infer<typeof recordOutboundCorrespondenceInputSchema> & {
  recipientProof?: z.infer<typeof recipientProofInput>;
};

function matchesOutbound(row: Entry, input: Outbound) {
  return (
    row.direction === 'outbound' &&
    row.recoveryAuthorityId === input.recoveryAuthorityId &&
    row.representationAuthorityId === input.representationAuthorityId &&
    row.sharingAuthorityId === (input.sharingAuthorityId ?? null) &&
    row.sharedDocumentCount === (input.sharedDocumentIds?.length ?? 0)
  );
}

async function replayEntry(
  { tx, tenantId, actorId }: LockedRegister,
  input: Outbound,
  proofPrincipal: boolean,
  row?: Entry
) {
  const conflict = { ok: false, code: 'conflict' } as const;
  if (!row || !matchesEntry(row, input, actorId)) return conflict;
  const success = { ok: true, correspondenceId: row.id } as const;
  if (!matchesOutbound(row, input)) return conflict;
  if (proofPrincipal) {
    const proof = await readDispatchProof({ tx, tenantId, actorId }, input.claimId, row.id);
    const requested = input.recipientProof;
    if (
      proof?.destination !== requested?.destination ||
      proof?.addressSource !== requested?.addressSource ||
      proof?.sourceReference !== requested?.sourceReference
    )
      return conflict;
  }
  if (!input.sharedDocumentIds?.length) return success;
  const links = await tx
    .select({ documentId: claimCorrespondenceDocuments.claimDocumentId })
    .from(claimCorrespondenceDocuments)
    .where(
      withTenant(
        tenantId,
        claimCorrespondenceDocuments.tenantId,
        and(
          eq(claimCorrespondenceDocuments.claimId, input.claimId),
          eq(claimCorrespondenceDocuments.correspondenceId, row.id)
        )
      )
    );
  const requested = new Set(input.sharedDocumentIds);
  return links.length === requested.size && links.every(link => requested.has(link.documentId))
    ? success
    : conflict;
}

async function reserveRecipientProof(
  { tx, tenantId, actorId }: LockedRegister,
  claimId: string,
  correspondenceId: string,
  input: z.infer<typeof recipientProofInput>
) {
  // The reserve trigger stamps the live recorder, time and empty state.
  await tx.insert(claimCorrespondenceDispatchProofs).values({
    tenantId,
    claimId,
    correspondenceId,
    destination: input.destination,
    addressSource: input.addressSource,
    sourceReference: input.sourceReference,
    recordedBy: actorId,
  });
}

async function recordOutbound(context: LockedRegister, input: Outbound, proofPrincipal: boolean) {
  const { tx, tenantId, actorId } = context;
  const existing = await findCorrelation(context, input);
  if (existing) return replayEntry(context, input, proofPrincipal, existing);

  const authorities = await lockOutboundAuthorities(context, input.claimId, input);
  const documents = await lockRegisterDocuments(
    tx,
    tenantId,
    input.claimId,
    input.sharedDocumentIds ?? []
  );
  if (!documents) return { ok: false, code: 'document_invalid' } as const;
  const decisionAt = await registerDecisionTime(tx);
  if (occurredTooLate(input.occurredAt, decisionAt)) return { ok: false, code: 'invalid' } as const;
  if (!(await outboundAuthoritiesAreValid(context, input, authorities, decisionAt))) {
    return { ok: false, code: 'authority_invalid' } as const;
  }
  const sharing = documents.length > 0;
  const proofId = input.recipientProof ? randomUUID() : undefined;
  if (proofId && input.recipientProof) {
    await reserveRecipientProof(context, input.claimId, proofId, input.recipientProof);
  }
  const created = await insertEntry(context, {
    ...entryFields(input),
    ...(proofId ? { id: proofId } : {}),
    direction: 'outbound',
    recoveryAuthorityId: input.recoveryAuthorityId,
    representationAuthorityId: input.representationAuthorityId,
    sharingAuthorityId: input.sharingAuthorityId ?? null,
    sharedDocumentCount: documents.length,
    sharingAttestedByUserId: sharing ? actorId : null,
    sharingAttestedAt: sharing ? decisionAt : null,
    recordedByStaffId: actorId,
    tenantId,
  });
  if (!created) {
    // The reservation is already written. Throw so a correlation collision rolls it back.
    if (proofId) throw new RecipientProofConflict();
    return replayEntry(context, input, proofPrincipal, await findCorrelation(context, input));
  }
  if (sharing)
    await tx.insert(claimCorrespondenceDocuments).values(
      documents.map(document => ({
        claimId: input.claimId,
        correspondenceId: created.id,
        claimDocumentId: document.id,
        documentBucket: document.bucket,
        documentFilePath: document.filePath,
        tenantId,
      }))
    );
  await insertRegisterAudit(context, {
    action: 'claim_correspondence.recorded',
    entityType: 'claim_correspondence',
    entityId: created.id,
    claimId: input.claimId,
    detail: { direction: 'outbound' },
  });
  return { ok: true, correspondenceId: created.id } as const;
}

class RecipientProofConflict extends Error {}

function outboundWriteFailure(error: unknown, attempt: number, data: Outbound) {
  if (error instanceof RecipientProofConflict) return { ok: false, code: 'conflict' } as const;
  if (retryRegisterDeadlock(error, attempt)) return undefined;
  return data.recipientProof ? recipientProofFailure(error) : registerFailure(error);
}

async function writeOutboundCorrespondence(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  input: unknown,
  schema: z.ZodType<Outbound>
) {
  const access = resolveRegisterWrite(session, authority, input, schema);
  if (!access.ok) return access;
  const { tenantId, actor } = access;
  const data = normalizeRegisterInput(access.data);
  const proofPrincipal = Boolean(resolveRecipientProofActor(session, authority));
  if (data.recipientProof && !proofPrincipal) return registerForbidden;
  const write = async (tx: TenantTransaction) => {
    if (data.recipientProof) {
      await lockRecipientProofCase({ tx, tenantId, actorId: actor.userId }, data.claimId);
    } else if (!(await lockCaseForRegister(tx, tenantId, data.claimId, actor))) {
      return registerForbidden;
    }
    return recordOutbound(
      { tx, tenantId, actorId: actor.userId, actorRole: actor.role },
      data,
      proofPrincipal
    );
  };
  for (let attempt = 1; ; attempt += 1) {
    try {
      if (proofPrincipal) return await withPrincipalTenantContext(access.authority, write);
      return await withTenantAuthority(access.authority, write);
    } catch (error) {
      const failure = outboundWriteFailure(error, attempt, data);
      if (failure) return failure;
    }
  }
}

export function recordOutboundCorrespondence(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  input: unknown
) {
  return writeOutboundCorrespondence(session, authority, input, outboundDecisionSchema);
}

export function recordOutboundCorrespondenceWithProof(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  input: unknown
) {
  return writeOutboundCorrespondence(
    session,
    authority,
    input,
    recordOutboundCorrespondenceWithProofInputSchema
  );
}
