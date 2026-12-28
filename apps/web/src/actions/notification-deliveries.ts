'use server';

import { deliveryListInput } from '@/features/admin/failed-deliveries/failed-deliveries-query';
import { mergeDeliveryLists } from '@/features/admin/failed-deliveries/server/merge-deliveries';
import { projectBillingDeliveries } from '@interdomestik/domain-membership-billing/renewal-notices';
import { actionFailure, defineAction } from '@/lib/safe-action';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import {
  projectClaimDeliveries,
  projectDeliveryOutcomes,
  redriveNotificationDelivery as redrive,
} from '@interdomestik/domain-communications/notification-deliveries';
import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';

const id = z.string().min(1).max(128);

export const listFailedNotificationDeliveries = defineAction({
  name: 'notifications.listFailedDeliveries',
  basis: {
    kind: 'role',
    roles: [ROLES.admin, ROLES.tenant_admin, ROLES.super_admin],
  },
  input: deliveryListInput,
  subject: { type: 'none' },
  async handler(input, { authority }) {
    if (input.cursor && input.status !== input.cursor.status)
      return actionFailure('VALIDATION_ERROR');
    return await withTenantAuthority(authority, async tx => {
      const claims = await projectClaimDeliveries(tx, input);
      const outcomes = await projectDeliveryOutcomes(tx, input);
      const billing = await projectBillingDeliveries(tx, authority, input);
      return mergeDeliveryLists([...claims, ...outcomes, ...billing], input);
    });
  },
});

export const redriveNotificationDelivery = defineAction({
  name: 'notifications.redriveDelivery',
  basis: {
    kind: 'role',
    roles: [ROLES.admin, ROLES.tenant_admin, ROLES.super_admin],
  },
  input: z.strictObject({ id }),
  subject: { type: 'none' },
  async handler(input, { authority, session, userRole }) {
    const updated = await withTenantAuthority(authority, tx =>
      redrive(tx, input.id, {
        actorId: session.user.id,
        actorRole: userRole,
      })
    );
    return updated ? { id: input.id } : actionFailure('conflict');
  },
});
