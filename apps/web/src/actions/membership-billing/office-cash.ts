'use server';

import { actionFailure, defineAction } from '@/lib/safe-action';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import {
  collectOfficeCash as collect,
  collectOfficeCashInputSchema,
  validateSaleBuyer,
} from '@interdomestik/domain-membership-billing/payment-port';
import { ROLES } from '@interdomestik/shared-auth';

export const collectOfficeCash = defineAction({
  name: 'membershipBilling.collectOfficeCash',
  basis: { kind: 'role', roles: [ROLES.staff] },
  input: collectOfficeCashInputSchema,
  subject: { type: 'none' },
  async handler(input, { authority, session: { user }, tenantId }) {
    // The wrapper's tenant is the access tenant. This sale requires the staff member's home tenant.
    const { principal } = readTenantAuthority(authority);
    if (
      user.tenantId !== tenantId ||
      !user.branchId ||
      principal?.userId !== user.id ||
      principal.branchId !== user.branchId
    ) {
      return actionFailure('FORBIDDEN');
    }

    const buyer = validateSaleBuyer(input.sale.buyer);
    if (!buyer.ok) return actionFailure('VALIDATION_ERROR', undefined, { issues: buyer.issues });

    const result = await collect(authority, input);
    if (result.ok) return result.receipt;
    if (result.code === 'not_found') {
      return actionFailure('FORBIDDEN', undefined, { conceal: 'NOT_FOUND' });
    }
    if (result.code === 'forbidden') return actionFailure('FORBIDDEN');
    if ('issues' in result) {
      return actionFailure('VALIDATION_ERROR', undefined, { issues: result.issues });
    }
    return actionFailure(result.code);
  },
});
