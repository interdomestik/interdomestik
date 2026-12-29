import 'server-only';

import { requireAdmittedMember } from '@/lib/privacy/require-member-acceptance';
import { isMemberUploadRole } from '@interdomestik/domain-claims/claims/member-upload-role';
import { UnauthorizedError } from '@interdomestik/shared-auth';
import * as Sentry from '@sentry/nextjs';
import { assertNoTenantLeak } from '../tenant-leak';
import { ensureClaimsAccess } from './guards';
import { mapClaimsToDto } from './mappers';
import { getMemberCasesQuery } from './member-list-query';
import type { MemberCasesDto, MemberCasesFilters } from './types';

export async function getMemberCases(
  params: Pick<
    MemberCasesFilters,
    'page' | 'perPage' | 'search' | 'statusFilter' | 'memberBucket' | 'memberExactStatus'
  >
): Promise<MemberCasesDto> {
  const admission = await requireAdmittedMember();
  if (!admission.ok || !isMemberUploadRole(admission.authorized.session.user.role)) {
    throw new UnauthorizedError();
  }
  if ('tenantId' in params || 'userId' in params) {
    throw new UnauthorizedError();
  }

  const { page, perPage, search, statusFilter, memberBucket, memberExactStatus } = params;
  return Sentry.withServerActionInstrumentation(
    'claims.list.fetch',
    { recordResponse: false },
    async () => {
      try {
        const access = ensureClaimsAccess(admission.authorized.session);
        Sentry.setTag('tenantId', access.tenantId);
        Sentry.setTag('role', access.role);
        if (access.branchId) Sentry.setTag('branchId', access.branchId);

        const { rows, facets, memberCounts, nextRequest } = await getMemberCasesQuery({
          ...access,
          page,
          perPage,
          search,
          statusFilter,
          memberBucket,
          memberExactStatus,
        });
        assertNoTenantLeak(rows, access.tenantId);

        const dto = mapClaimsToDto(rows, facets, {
          page: page || 1,
          perPage: perPage || 20,
          role: access.role,
          statusFilter,
          memberCounts,
          memberBucket,
        });
        return { ...dto, memberCounts, nextRequest };
      } catch (error) {
        Sentry.captureException(error, { tags: { domain: 'claims', action: 'getMemberCases' } });
        throw error;
      }
    }
  );
}
