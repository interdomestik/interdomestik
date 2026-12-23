import 'server-only';

import { authorizePublicSiteTenant } from '@interdomestik/database';
import { readPilotSwitch } from '@interdomestik/database/pilot-switch';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import * as Sentry from '@sentry/nextjs';

import type { TenantId } from './tenant-hosts';

export async function authorizeOpenPublicIntake(
  tenantId: TenantId | null
): Promise<TenantAuthority | null> {
  if (!tenantId) {
    return null;
  }

  try {
    const authority = await authorizePublicSiteTenant(tenantId);
    if (!authority) {
      return null;
    }

    if (await readOpenSwitch(authority, 'public_intake')) {
      return authority;
    }
    return null;
  } catch (error) {
    Sentry.captureException(error, { tags: { operation: 'pilot.publicIntakeAdmission' } });
    return null;
  }
}

function readOpenSwitch(authority: TenantAuthority, key: 'public_intake' | 'new_sales') {
  const { accessTenantId } = readTenantAuthority(authority);
  return withTenantAuthority(authority, async tx => {
    const admission = await readPilotSwitch(tx, accessTenantId, key);
    return admission.state === 'open';
  });
}

export async function isPublicCheckoutOpen(authority: TenantAuthority): Promise<boolean> {
  try {
    return await readOpenSwitch(authority, 'new_sales');
  } catch (error) {
    Sentry.captureException(error, { tags: { operation: 'pilot.publicCheckoutAdmission' } });
    return false;
  }
}

/**
 * What a public page may offer now. It decides words and links only and admits no sale: every sale
 * path asks its own guard. As on the price page, a closed intake closes the sales as well.
 */
export async function readPublicOffer(
  tenantId: TenantId | null
): Promise<Readonly<{ intakeOpen: boolean; salesOpen: boolean }>> {
  const authority = await authorizeOpenPublicIntake(tenantId);
  if (!authority) return { intakeOpen: false, salesOpen: false };
  return { intakeOpen: true, salesOpen: await isPublicCheckoutOpen(authority) };
}

export async function isPublicIntakeOpenForTenant(tenantId: TenantId): Promise<boolean> {
  return (await authorizeOpenPublicIntake(tenantId)) !== null;
}
