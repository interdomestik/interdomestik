import type { claimAuthorities } from '@interdomestik/database';
import { caseAuthorityScopes } from './outward-action-requirements';

type AuthorityKind = keyof typeof caseAuthorityScopes;
type AuthorityRow = typeof claimAuthorities.$inferSelect;
type GrantInput = {
  kind: AuthorityKind;
  version: string;
  evidenceDocumentId: string;
  jurisdictionCountryCode?: string;
  purpose?: string;
  grantedAt: string;
  expiresAt?: string | null;
};

export function toGrantFields(input: GrantInput) {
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

export function replayAuthority(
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
