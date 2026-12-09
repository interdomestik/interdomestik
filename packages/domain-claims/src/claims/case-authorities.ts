import {
  and,
  asc,
  claimAuthorities,
  eq,
  isNull,
  sql,
  type TenantTransaction,
} from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';
import { z } from 'zod';
import {
  grantDecisionSchema,
  insertAuthority,
  recordCaseAuthorityInputSchema,
} from './case-authority-grant';
import {
  lockCaseForRegister,
  registerClaimInput,
  registerFailure,
  registerForbidden,
  resolveRegisterRead,
  resolveRegisterWrite,
  registerUuid,
  retryRegisterDeadlock,
  type LockedRegister,
  normalizeRegisterInput,
} from './case-register-access';
import { caseAuthorityScopes } from './outward-action-requirements';
import type { ClaimsSession } from './types';

export { recordCaseAuthorityInputSchema };

const authorityScope = z.enum(caseAuthorityScopes);

export const revokeCaseAuthorityInputSchema = registerClaimInput.extend({
  authorityId: registerUuid,
});
type RevokeAuthority = z.infer<typeof revokeCaseAuthorityInputSchema>;
export { registerClaimInput as listCaseAuthoritiesInputSchema } from './case-register-access';

export async function recordCaseAuthority(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  input: unknown
) {
  const access = resolveRegisterWrite(session, authority, input, grantDecisionSchema);
  if (!access.ok) return access;
  const { tenantId, actor } = access;
  const data = normalizeRegisterInput(access.data);
  try {
    return await withTenantAuthority(access.authority, async tx => {
      if (!(await lockCaseForRegister(tx, tenantId, data.claimId, actor))) return registerForbidden;
      return insertAuthority({ tx, tenantId, actorId: actor.userId }, actor.role ?? '', data);
    });
  } catch (error) {
    return registerFailure(error);
  }
}

async function revokeAuthority({ tx, tenantId, actorId }: LockedRegister, input: RevokeAuthority) {
  const [existing] = await tx
    .select({ id: claimAuthorities.id, revokedBy: claimAuthorities.revokedByUserId })
    .from(claimAuthorities)
    .where(
      withTenant(
        tenantId,
        claimAuthorities.tenantId,
        and(eq(claimAuthorities.claimId, input.claimId), eq(claimAuthorities.id, input.authorityId))
      )
    )
    .for('update');
  if (!existing) return { ok: false, code: 'authority_invalid' } as const;
  if (existing.revokedBy === actorId) return { ok: true, authorityId: existing.id } as const;
  if (existing.revokedBy) return { ok: false, code: 'conflict' } as const;
  const [updated] = await tx
    .update(claimAuthorities)
    .set({
      revokedAt: sql`pg_catalog.clock_timestamp()`,
      revokedByUserId: actorId,
    })
    .where(
      withTenant(
        tenantId,
        claimAuthorities.tenantId,
        and(
          eq(claimAuthorities.claimId, input.claimId),
          eq(claimAuthorities.id, input.authorityId),
          isNull(claimAuthorities.revokedAt)
        )
      )
    )
    .returning({ id: claimAuthorities.id });
  return updated
    ? ({ ok: true, authorityId: updated.id } as const)
    : ({ ok: false, code: 'conflict' } as const);
}

export async function revokeCaseAuthority(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  input: unknown
) {
  const access = resolveRegisterWrite(session, authority, input, revokeCaseAuthorityInputSchema);
  if (!access.ok) return access;
  const { tenantId, actor } = access;
  const data = normalizeRegisterInput(access.data);
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await withTenantAuthority(access.authority, async tx => {
        if (!(await lockCaseForRegister(tx, tenantId, data.claimId, actor))) {
          return registerForbidden;
        }
        return revokeAuthority({ tx, tenantId, actorId: actor.userId }, data);
      });
    } catch (error) {
      if (!retryRegisterDeadlock(error, attempt)) return registerFailure(error);
    }
  }
}

async function readAuthorities(tx: TenantTransaction, tenantId: string, claimId: string) {
  const rows = await tx
    .select({
      id: claimAuthorities.id,
      kind: claimAuthorities.kind,
      scope: claimAuthorities.scope,
      evidenceDocumentId: claimAuthorities.evidenceDocumentId,
      version: claimAuthorities.version,
      jurisdictionCountryCode: claimAuthorities.jurisdictionCountryCode,
      jurisdictionAttestedByUserId: claimAuthorities.jurisdictionAttestedByUserId,
      jurisdictionAttestedAt: claimAuthorities.jurisdictionAttestedAt,
      purpose: claimAuthorities.purpose,
      grantedAt: claimAuthorities.grantedAt,
      expiresAt: claimAuthorities.expiresAt,
      revokedAt: claimAuthorities.revokedAt,
      revokedByUserId: claimAuthorities.revokedByUserId,
      recordedByStaffId: claimAuthorities.recordedByStaffId,
      createdAt: claimAuthorities.createdAt,
    })
    .from(claimAuthorities)
    .where(
      withTenant(tenantId, claimAuthorities.tenantId, and(eq(claimAuthorities.claimId, claimId)))
    )
    .orderBy(asc(claimAuthorities.createdAt), asc(claimAuthorities.id));
  return {
    authorities: rows.map(row => ({
      ...row,
      kind: recordCaseAuthorityInputSchema.shape.kind.parse(row.kind),
      scope: authorityScope.parse(row.scope),
      jurisdictionAttestedAt: row.jurisdictionAttestedAt?.toISOString() ?? null,
      grantedAt: row.grantedAt.toISOString(),
      expiresAt: row.expiresAt?.toISOString() ?? null,
      revokedAt: row.revokedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export type CaseAuthorityEntry = Awaited<ReturnType<typeof readAuthorities>>['authorities'][number];

export async function listCaseAuthorities(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  input: unknown
) {
  const access = resolveRegisterRead(session, authority, input, 'full');
  if (!access.ok) return access;
  const { tenantId, actor, data } = access;
  return withTenantAuthority(access.authority, async tx => {
    if (!(await lockCaseForRegister(tx, tenantId, data.claimId, actor, 'full'))) {
      return registerForbidden;
    }
    return { ...(await readAuthorities(tx, tenantId, data.claimId)), ok: true as const };
  });
}
