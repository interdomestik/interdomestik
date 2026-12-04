'use server';

import { actionFailure, defineAction } from '@/lib/safe-action';
import {
  getSaleOffer as quote,
  getSaleOfferInputSchema,
  publishPlanVersion as publish,
  publishPlanVersionInputSchema,
  recordSale as sell,
  recordSaleInputSchema,
  validateSaleBuyer,
  withdrawPlanVersion as withdraw,
  withdrawPlanVersionInputSchema,
} from '@interdomestik/domain-membership-billing/payment-port';
import { ROLES } from '@interdomestik/shared-auth';
import { getTranslations } from 'next-intl/server';

function saleFailure(code: string) {
  if (code === 'not_found') return actionFailure('FORBIDDEN', undefined, { conceal: 'NOT_FOUND' });
  if (code === 'forbidden') return actionFailure('FORBIDDEN');
  return actionFailure(code);
}

export const publishPlanVersion = defineAction({
  name: 'membershipBilling.publishPlanVersion',
  basis: { kind: 'role', roles: [ROLES.tenant_admin] },
  input: publishPlanVersionInputSchema,
  subject: { type: 'none' },
  async handler(input, { authority, session }) {
    const result = await publish(authority, input, session.user);
    return result.ok ? result.version : saleFailure(result.code);
  },
});

export const withdrawPlanVersion = defineAction({
  name: 'membershipBilling.withdrawPlanVersion',
  basis: { kind: 'role', roles: [ROLES.tenant_admin] },
  input: withdrawPlanVersionInputSchema,
  subject: { type: 'none' },
  async handler(input, { authority, session }) {
    const result = await withdraw(authority, input, session.user);
    return result.ok ? result.version : saleFailure(result.code);
  },
});

export const getSaleOffer = defineAction({
  name: 'membershipBilling.getSaleOffer',
  basis: { kind: 'role', roles: [ROLES.agent, ROLES.staff, ROLES.tenant_admin] },
  input: getSaleOfferInputSchema,
  subject: { type: 'none' },
  async handler(input, { authority, session }) {
    const result = await quote(authority, input, session.user);
    return result.ok ? result.offer : saleFailure(result.code);
  },
});

export const recordSale = defineAction({
  name: 'membershipBilling.recordSale',
  basis: { kind: 'role', roles: [ROLES.agent, ROLES.staff, ROLES.tenant_admin] },
  input: recordSaleInputSchema,
  subject: { type: 'none' },
  async handler(input, { authority, session }) {
    const buyer = validateSaleBuyer(input.buyer);
    if (!buyer.ok) return actionFailure('VALIDATION_ERROR', undefined, { issues: buyer.issues });
    const result = await sell(authority, input, session.user);
    if ('issues' in result) {
      return actionFailure('VALIDATION_ERROR', undefined, { issues: result.issues });
    }
    if (!result.ok && result.code === 'CLOSED') {
      const t = await getTranslations('pricing');
      return actionFailure(result.code, t('CLOSED'));
    }
    return result.ok ? result.sale : saleFailure(result.code);
  },
});
