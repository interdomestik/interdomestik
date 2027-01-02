'use server';

import { actionFailure, defineAction } from '@/lib/safe-action';
import { listSaleOffers as listQuotes } from '@interdomestik/domain-membership-billing/payment-port';
import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';

export const listSaleOffers = defineAction({
  name: 'membershipBilling.listSaleOffers',
  basis: { kind: 'role', roles: [ROLES.agent, ROLES.staff, ROLES.tenant_admin] },
  input: z.strictObject({}),
  subject: { type: 'none' },
  async handler(_input, { authority, session }) {
    const result = await listQuotes(authority, session.user);
    if (result.ok) return result.offers;
    return actionFailure(result.code === 'forbidden' ? 'FORBIDDEN' : result.code);
  },
});
