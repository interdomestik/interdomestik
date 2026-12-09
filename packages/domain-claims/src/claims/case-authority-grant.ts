import { and, asc, auditLog, claimAuthorities, eq } from '@interdomestik/database';
import { withTenant } from '@interdomestik/database/tenant-security';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  lockRegisterDocuments,
  registerClaimInput,
  registerDecisionTime,
  registerId,
  registerText,
  registerTimestamp,
  registerUuid,
  type LockedRegister,
} from './case-register-access';
import { caseAuthorityScopes } from './outward-action-requirements';

type AuthorityKind = keyof typeof caseAuthorityScopes;

export const recordCaseAuthorityInputSchema = registerClaimInput.extend({
  correlationId: registerUuid,
  kind: z.enum(Object.keys(caseAuthorityScopes) as AuthorityKind[]),
  evidenceDocumentId: registerId,
  version: registerText(50),
  grantedAt: registerTimestamp,
  expiresAt: registerTimestamp.nullish(),
  jurisdictionCountryCode: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  jurisdictionAppropriateConfirmed: z.literal(true).optional(),
  purpose: registerText(500).optional(),
});

export const grantDecisionSchema = recordCaseAuthorityInputSchema.refine(input => {
  const requiresJurisdiction = input.kind === 'power_of_attorney';
  const requiresPurpose = input.kind === 'consent_or_lawful_basis';
  return (
    requiresJurisdiction === Boolean(input.jurisdictionCountryCode) &&
    requiresJurisdiction === Boolean(input.jurisdictionAppropriateConfirmed) &&
    requiresPurpose === Boolean(input.purpose) &&
    (!input.expiresAt || Date.parse(input.expiresAt) > Date.parse(input.grantedAt))
  );
});

export type RecordAuthority = z.infer<typeof recordCaseAuthorityInputSchema>;
type AuthorityRow = typeof claimAuthorities.$inferSelect;

function toGrantFields(input: RecordAuthority) {
  return {
    kind: input.kind,
    scope: caseAuthorityScopes[input.kind],
    version: input.version,
    evidenceDocumentId: input.evidenceDocumentId,
    jurisdictionCountryCode: input.jurisdictionCountryCode ?? null,
    purpose: input.purpose ?? null,
    grantedAt: new Date(input.grantedAt),
    expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
  };
}

function replayAuthority(
  row: AuthorityRow | undefined,
  fields: ReturnType<typeof toGrantFields>,
  actorId: string
) {
  if (
    row?.recordedByStaffId === actorId &&
    row.kind === fields.kind &&
    row.version === fields.version &&
    row.evidenceDocumentId === fields.evidenceDocumentId &&
    row.jurisdictionCountryCode === fields.jurisdictionCountryCode &&
    row.purpose === fields.purpose &&
    row.grantedAt.getTime() === fields.grantedAt.getTime() &&
    row.expiresAt?.getTime() === fields.expiresAt?.getTime()
  ) {
    return { ok: true, authorityId: row.id } as const;
  }
  return { ok: false, code: 'conflict' } as const;
}

// Same kind on the same case: an unrevoked row (active or merely expired) keeps the slot and the
// answer stays `conflict`; only explicitly revoked rows leave it open for a NEW row. A revoked or
// expired row is never updated back to active.
async function priorKindRows(
  { tx, tenantId }: LockedRegister,
  input: Pick<RecordAuthority, 'claimId' | 'kind'>
) {
  return tx
    .select({ id: claimAuthorities.id, revokedAt: claimAuthorities.revokedAt })
    .from(claimAuthorities)
    .where(
      withTenant(
        tenantId,
        claimAuthorities.tenantId,
        and(eq(claimAuthorities.claimId, input.claimId), eq(claimAuthorities.kind, input.kind))
      )
    )
    .orderBy(asc(claimAuthorities.createdAt), asc(claimAuthorities.id));
}

async function auditRegrant(
  { tx, tenantId, actorId }: LockedRegister,
  actorRole: string,
  input: RecordAuthority,
  authorityId: string,
  replacedAuthorityIds: readonly string[]
) {
  const rows = await tx
    .insert(auditLog)
    .values({
      id: randomUUID(),
      tenantId,
      actorId,
      actorRole,
      action: 'claim.case_authority_regranted',
      entityType: 'claim',
      entityId: input.claimId,
      metadata: { authorityId, kind: input.kind, replacedAuthorityIds },
    })
    .returning({ id: auditLog.id });
  // A missing audit row aborts the whole transaction, so the new grant is not kept.
  if (rows.length !== 1) throw new Error('Case authority regrant audit row was not persisted');
}

export async function insertAuthority(
  locked: LockedRegister,
  actorRole: string,
  input: RecordAuthority
) {
  const { tx, tenantId, actorId } = locked;
  const fields = toGrantFields(input);
  const [existing] = await tx
    .select()
    .from(claimAuthorities)
    .where(
      withTenant(
        tenantId,
        claimAuthorities.tenantId,
        and(
          eq(claimAuthorities.claimId, input.claimId),
          eq(claimAuthorities.correlationId, input.correlationId)
        )
      )
    );
  if (existing) return replayAuthority(existing, fields, actorId);

  const prior = await priorKindRows(locked, input);
  if (prior.some(row => !row.revokedAt)) return { ok: false, code: 'conflict' } as const;

  const documents = await lockRegisterDocuments(tx, tenantId, input.claimId, [
    input.evidenceDocumentId,
  ]);
  const evidence = documents?.[0];
  if (!evidence) return { ok: false, code: 'document_invalid' } as const;
  const decisionAt = await registerDecisionTime(tx);
  if (fields.grantedAt > decisionAt) return { ok: false, code: 'authority_invalid' } as const;
  const attests = input.kind === 'power_of_attorney';
  const [created] = await tx
    .insert(claimAuthorities)
    .values({
      ...fields,
      claimId: input.claimId,
      correlationId: input.correlationId,
      evidenceBucket: evidence.bucket,
      evidenceFilePath: evidence.filePath,
      jurisdictionAttestedByUserId: attests ? actorId : null,
      jurisdictionAttestedAt: attests ? decisionAt : null,
      recordedByStaffId: actorId,
      tenantId,
    })
    .onConflictDoNothing({ target: [claimAuthorities.tenantId, claimAuthorities.correlationId] })
    .returning({ id: claimAuthorities.id });
  if (created) {
    if (prior.length > 0) {
      await auditRegrant(
        locked,
        actorRole,
        input,
        created.id,
        prior.map(row => row.id)
      );
    }
    return { ok: true, authorityId: created.id } as const;
  }
  const [concurrent] = await tx
    .select()
    .from(claimAuthorities)
    .where(
      withTenant(
        tenantId,
        claimAuthorities.tenantId,
        and(
          eq(claimAuthorities.claimId, input.claimId),
          eq(claimAuthorities.correlationId, input.correlationId)
        )
      )
    );
  return replayAuthority(concurrent, fields, actorId);
}
