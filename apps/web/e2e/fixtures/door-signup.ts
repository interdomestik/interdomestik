import { db, eq, user } from '@interdomestik/database';

/**
 * One entry door (owner, 2026-12-19): public sign-up on the door creates the member only in the
 * door's admission tenant, with tenant classification pending (onboarding mode `deferred`). Routing
 * a new member to another tenant is the owner's follow-up intake lane; until then a test that needs
 * a throwaway member in its lane tenant classifies the member as an admin would.
 */
export const DOOR_ADMISSION_TENANT = process.env.DEFAULT_PUBLIC_TENANT_ID || 'tenant_ks';

export const DOOR_SIGNUP_ONBOARDING = Object.freeze({
  mode: 'deferred',
  tenant: DOOR_ADMISSION_TENANT,
});

/** Classifies a throwaway member into the lane tenant (test data only). */
export async function classifyThrowawayMember(userId: string, tenantId: string): Promise<void> {
  await db
    .update(user)
    .set({ tenantId, tenantClassificationPending: false })
    .where(eq(user.id, userId));
}
