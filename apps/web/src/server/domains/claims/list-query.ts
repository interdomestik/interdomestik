import 'server-only';

import type { TenantAuthority } from '@interdomestik/database/tenant-authority';

import { assertNoTenantLeak } from '../tenant-leak';
import { getMemberCasesQuery } from './member-list-query';
import { getClaimsListQuery } from './queries';
import type { ClaimsListV2Filters } from './types';

export async function getTenantSafeClaimsListQuery(
  authority: TenantAuthority,
  filters: ClaimsListV2Filters,
  expectedTenantId: string
) {
  const result = filters.memberView
    ? await getMemberCasesQuery(authority, filters)
    : {
        ...(await getClaimsListQuery(authority, filters)),
        memberCounts: undefined,
        nextRequest: undefined,
      };

  assertNoTenantLeak(result.rows, expectedTenantId);

  return result;
}
