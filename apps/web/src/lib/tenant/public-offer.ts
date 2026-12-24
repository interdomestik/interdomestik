import 'server-only';

import { authorizeOpenPublicIntake, isPublicCheckoutOpen } from './public-intake-admission';
import type { TenantId } from './tenant-hosts';

export type PublicOffer = Readonly<{ intakeOpen: boolean; salesOpen: boolean }>;

/**
 * What a public page may offer now. It decides words and links only and admits no sale: every sale
 * path asks its own guard. As on the price page, a closed intake closes the sales as well.
 */
export async function readPublicOffer(tenantId: TenantId | null): Promise<PublicOffer> {
  const authority = await authorizeOpenPublicIntake(tenantId);
  if (!authority) return { intakeOpen: false, salesOpen: false };
  return { intakeOpen: true, salesOpen: await isPublicCheckoutOpen(authority) };
}
