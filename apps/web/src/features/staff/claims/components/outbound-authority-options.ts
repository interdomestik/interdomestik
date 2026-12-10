import type { CaseAuthorityEntry } from '@interdomestik/domain-claims/claims/case-authorities';

/**
 * The authorities an outbound entry may name: granted, unexpired and unrevoked at `now`, the same
 * test the server and the database apply at decision time. An expired but unrevoked authority is
 * not offered here; it stays listed (and revocable) in the register, where it holds its slot.
 */
export function validAuthorities(authorities: readonly CaseAuthorityEntry[], now: number) {
  return authorities.filter(
    entry =>
      !entry.revokedAt &&
      Date.parse(entry.grantedAt) <= now &&
      (!entry.expiresAt || Date.parse(entry.expiresAt) > now)
  );
}
