import {
  and,
  asc,
  claimCorrespondence,
  claimCorrespondenceDispatchFiles,
  claimCorrespondenceDispatchProofs,
  claimCorrespondenceObservations,
  claims,
  eq,
  sql,
} from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withRefusalDetail } from '../refusal-detail';
import { withTenant } from '@interdomestik/database/tenant-security';
import type { z } from 'zod';
import {
  registerFailure,
  registerForbidden,
  resolveRegisterQueueActor,
  retryRegisterDeadlock,
  type LockedRegister,
  type RegisterActor,
} from './case-register-access';
import {
  correctCorrespondenceObservationInputSchema,
  recipientProofQuery,
  recordCorrespondenceObservationInputSchema,
  type Correction,
  type Observation,
} from './correspondence-recipient-proof-input';
import type { ClaimsSession } from './types';

export function resolveRecipientProofActor(
  session: ClaimsSession | null,
  authority: TenantAuthority | null
): { tenantId: string; actor: RegisterActor; authority: TenantAuthority } | null {
  const access = resolveRegisterQueueActor(session, authority);
  return access && authority && readTenantAuthority(authority).purpose === 'session'
    ? { ...access, authority }
    : null;
}

class RecipientProofUnavailable extends Error {}

const dispatchProofRefused = withRefusalDetail(
  { ...registerForbidden },
  'caseAdmitted',
  true as const
);

function recipientProofAccessFailure(error: object) {
  // The observation trigger shares P1206 between denied case access and a missing proof.
  return 'message' in error &&
    error.message === 'Assigned staff access to a dispatch proof is required'
    ? dispatchProofRefused
    : registerForbidden;
}

export function recipientProofFailure(error: unknown) {
  if (error instanceof RecipientProofUnavailable) return registerForbidden;
  for (let cause = error, depth = 0; cause && typeof cause === 'object' && depth < 4; depth += 1) {
    if ('code' in cause) {
      if (cause.code === 'P1206') return recipientProofAccessFailure(cause);
      if (
        cause.code === '40001' ||
        (cause.code === '23505' &&
          'constraint_name' in cause &&
          (cause.constraint_name === 'claim_observations_correlation_uq' ||
            cause.constraint_name === 'claim_observations_correction_uq'))
      )
        return { ok: false, code: 'conflict' } as const;
    }
    cause = 'cause' in cause ? cause.cause : undefined;
  }
  return registerFailure(error);
}

export async function lockRecipientProofCase({ tx, tenantId }: LockedRegister, claimId: string) {
  const [row] = await tx
    .select({
      locked: sql`public.claim_recipient_proof_lock(${claims.tenantId}, ${claims.id})`,
    })
    .from(claims)
    .where(withTenant(tenantId, claims.tenantId, eq(claims.id, claimId)));
  if (!row) throw new RecipientProofUnavailable();
}

export async function readDispatchProof(
  { tx, tenantId }: LockedRegister,
  claimId: string,
  correspondenceId: string
) {
  const [proof] = await tx
    .select()
    .from(claimCorrespondenceDispatchProofs)
    .where(
      withTenant(
        tenantId,
        claimCorrespondenceDispatchProofs.tenantId,
        and(
          eq(claimCorrespondenceDispatchProofs.claimId, claimId),
          eq(claimCorrespondenceDispatchProofs.correspondenceId, correspondenceId)
        )
      )
    );
  return proof;
}

async function appendObservation(
  { tx, tenantId, actorId }: LockedRegister,
  data: Observation | Correction
) {
  const correction = 'correctsId' in data;
  const kind = correction ? 'correction' : data.kind;
  const evidenceDocumentId =
    !correction && 'documentId' in data.evidence ? data.evidence.documentId : null;
  const receiptReference =
    !correction && 'receiptReference' in data.evidence ? data.evidence.receiptReference : null;
  const [result] = await tx
    .insert(claimCorrespondenceObservations)
    .values({
      tenantId,
      claimId: data.claimId,
      correspondenceId: data.correspondenceId,
      correlationId: data.correlationId,
      kind,
      eventAt: new Date(data.eventAt),
      evidenceDocumentId,
      receiptReference,
      attestation: correction ? null : data.attestation,
      correctsId: correction ? data.correctsId : null,
      correctionReason: correction ? data.reason : null,
      recordedBy: actorId,
    })
    .returning({ id: claimCorrespondenceObservations.id });
  if (result) return { ok: true, observationId: result.id } as const;
  const [replay] = await tx
    .select({ id: claimCorrespondenceObservations.id })
    .from(claimCorrespondenceObservations)
    .where(
      withTenant(
        tenantId,
        claimCorrespondenceObservations.tenantId,
        and(
          eq(claimCorrespondenceObservations.claimId, data.claimId),
          eq(claimCorrespondenceObservations.correspondenceId, data.correspondenceId),
          eq(claimCorrespondenceObservations.correlationId, data.correlationId)
        )
      )
    );
  return replay
    ? ({ ok: true, observationId: replay.id } as const)
    : ({ ok: false, code: 'conflict' } as const);
}

async function writeObservation<I extends Observation | Correction>(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  input: unknown,
  schema: z.ZodType<I>
) {
  const access = resolveRecipientProofActor(session, authority);
  if (!access) return registerForbidden;
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid' } as const;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await withPrincipalTenantContext(access.authority, tx =>
        appendObservation(
          { tx, tenantId: access.tenantId, actorId: access.actor.userId },
          parsed.data
        )
      );
    } catch (error) {
      if (!retryRegisterDeadlock(error, attempt)) return recipientProofFailure(error);
    }
  }
}

export function recordCorrespondenceObservation(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  input: unknown
) {
  return writeObservation(session, authority, input, recordCorrespondenceObservationInputSchema);
}

export function correctCorrespondenceObservation(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  input: unknown
) {
  return writeObservation(session, authority, input, correctCorrespondenceObservationInputSchema);
}

export async function readCorrespondenceRecipientProof(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  input: unknown
) {
  const access = resolveRecipientProofActor(session, authority);
  if (!access) return registerForbidden;
  const parsed = recipientProofQuery.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid' } as const;
  const { claimId, correspondenceId } = parsed.data;
  const { tenantId } = access;
  try {
    return await withPrincipalTenantContext(access.authority, async tx => {
      await lockRecipientProofCase({ tx, tenantId, actorId: access.actor.userId }, claimId);
      const [entry] = await tx
        .select({ id: claimCorrespondence.id, occurredAt: claimCorrespondence.occurredAt })
        .from(claimCorrespondence)
        .where(
          withTenant(
            tenantId,
            claimCorrespondence.tenantId,
            and(
              eq(claimCorrespondence.claimId, claimId),
              eq(claimCorrespondence.id, correspondenceId),
              eq(claimCorrespondence.direction, 'outbound')
            )
          )
        );
      if (!entry) return dispatchProofRefused;
      const proof = await readDispatchProof(
        { tx, tenantId, actorId: access.actor.userId },
        claimId,
        correspondenceId
      );
      if (!proof) return { ok: true, state: 'unknown', correspondenceId } as const;
      const manifest = await tx
        .select({
          documentId: claimCorrespondenceDispatchFiles.documentId,
          uploadedAt: claimCorrespondenceDispatchFiles.uploadedAt,
        })
        .from(claimCorrespondenceDispatchFiles)
        .where(
          withTenant(
            tenantId,
            claimCorrespondenceDispatchFiles.tenantId,
            and(
              eq(claimCorrespondenceDispatchFiles.claimId, claimId),
              eq(claimCorrespondenceDispatchFiles.correspondenceId, correspondenceId)
            )
          )
        )
        .orderBy(asc(claimCorrespondenceDispatchFiles.documentId));
      const observations = await tx
        .select()
        .from(claimCorrespondenceObservations)
        .where(
          withTenant(
            tenantId,
            claimCorrespondenceObservations.tenantId,
            and(
              eq(claimCorrespondenceObservations.claimId, claimId),
              eq(claimCorrespondenceObservations.correspondenceId, correspondenceId)
            )
          )
        )
        .orderBy(
          asc(claimCorrespondenceObservations.recordedAt),
          asc(claimCorrespondenceObservations.id)
        );
      let state: 'acknowledged' | 'delivered' | 'sent' = 'sent';
      if (proof.activeAcknowledgedId) {
        state = 'acknowledged';
      } else if (proof.activeDeliveredId) {
        state = 'delivered';
      }
      return {
        ok: true,
        state,
        proof,
        manifest,
        observations,
        occurredAt: entry.occurredAt,
      } as const;
    });
  } catch (error) {
    return recipientProofFailure(error);
  }
}
