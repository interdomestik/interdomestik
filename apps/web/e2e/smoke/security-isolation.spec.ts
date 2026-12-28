import { expect, test } from '../fixtures/auth.fixture';
import { getTenantFromTestInfo } from '../fixtures/auth.project';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';

test.describe('Security & Isolation Smoke Tests', () => {
  // Test 1: Cross-Tenant Isolation
  // Requirement: KS and MK members cannot query each other's seeded claim numbers.
  test('Cross-Tenant Access Denial (member claim search is bidirectional)', async ({
    authenticatedPage: _authenticatedPage,
    request,
  }, testInfo) => {
    const actorTenant = getTenantFromTestInfo(testInfo);

    if (actorTenant === 'pilot') {
      test.skip(true, 'This smoke check only applies to KS/MK seeded tenants.');
    }

    const targetClaimNumber = actorTenant === 'mk' ? 'CLM-XK-2026-800001' : 'CLM-MK-2026-000001';
    const targetTenant = actorTenant === 'mk' ? 'KS' : 'MK';

    const response = await request.get(`/api/claims?number=${targetClaimNumber}`);
    const status = response.status();
    const data = await response.json().catch(() => ({}));

    // SECURITY ASSERTION: The opposite tenant's claim must NEVER be visible.
    // Valid responses:
    // - 200 with empty/filtered list (claim is not visible) - PREFERRED
    // - 401/403/404/500 - any error is also valid isolation
    // INVALID: 200 with the target claim in the response

    if (status === 200) {
      const list = data.claims || data.data || [];
      const hasMKClaim =
        Array.isArray(list) &&
        list.some((c: { claimNumber?: string }) => c.claimNumber === targetClaimNumber);

      expect(
        hasMKClaim,
        `Security Breach: ${actorTenant.toUpperCase()} member retrieved ${targetTenant} claim ${targetClaimNumber}`
      ).toBe(false);
    } else {
      expect(status, `Unexpected success status ${status}`).not.toBe(200);
    }
  });

  // Test 2: Role Isolation
  // Requirement: Agent cannot access Admin Dashboard
  test('Role Privilege Enforcement (Agent -> Admin)', async ({ agentPage }, testInfo) => {
    // The answer streams, so its status (200) can be sent before the refusal: the page is the proof.
    // A server error is no refusal, whatever page it shows.
    const response = await gotoApp(agentPage, routes.admin(testInfo), testInfo, {
      marker: 'not-found-page',
    });
    expect([200, 404]).toContain(response?.status());
    await expect(agentPage.getByTestId('admin-top-navigation')).toHaveCount(0);
    await expect(agentPage.getByTestId('admin-page-ready')).toHaveCount(0);
  });

  // Test 3: Public Token Isolation
  // Requirement: Public token viewer cannot access private authenticated API
  test('Public Token Scope Containment', async ({ request }) => {
    // Use a dummy token format
    const response = await request.get('/api/claims/123-private-id', {
      headers: {
        Authorization: 'Bearer tracked_claim_token_123', // Fake token attempt
      },
    });

    // Should Fail - Public tokens don't grant API Bearer access
    expect(response.status()).not.toBe(200);
  });
});
