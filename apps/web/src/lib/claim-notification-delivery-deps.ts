import { resolveTenantEmailOrigins } from '@/lib/email-link-origins';
import { coerceTenantId } from '@/lib/tenant/tenant-hosts';
import type { DeliveryDependencies } from '@interdomestik/domain-communications/notification-deliveries';

export const claimNotificationDeliveryDeps: DeliveryDependencies = {
  appOrigin(tenantId) {
    const tenant = coerceTenantId(tenantId);
    if (!tenant) throw new Error('Notification tenant origin is unavailable');
    // One door: every tenant's members return to this deployment's door origin.
    return resolveTenantEmailOrigins(tenant).appOrigin;
  },
};
