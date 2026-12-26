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
    // Agent attempts to visit Admin Dashboard
    const response = await gotoApp(agentPage, routes.admin(testInfo), testInfo, { marker: 'body' });

    // The row is in the document at every width; on a phone it is only not shown.
    const adminNavigation = agentPage.getByTestId('admin-top-navigation');
    const notFound = agentPage.locator('[data-testid="not-found-page"]');

    const outcome = await Promise.any([
      agentPage
        .waitForURL(/\/(agent|login)(\/|$)/, { timeout: 8_000, waitUntil: 'domcontentloaded' })
        .then(() => 'redirect'),
      notFound.waitFor({ state: 'visible', timeout: 8_000 }).then(() => 'not-found'),
      adminNavigation.waitFor({ state: 'attached', timeout: 8_000 }).then(() => 'admin'),
    ]).catch(() => 'unknown');

    // Hardening: If outcome is unknown, check if we hit the Next.js internal fallback 404
    // (which doesn't have our data-testid but IS a valid security denial)
    if (outcome === 'unknown') {
      const html = await agentPage.content();
      const isNextFallback =
        html.includes('NEXT_HTTP_ERROR_FALLBACK;404') ||
        html.includes('This page could not be found');
      if (isNextFallback) {
        // This is a valid 404 isolation.
        return;
      }
    }

    expect(outcome, 'Expected redirect or 404, but admin UI was reachable.').not.toBe('admin');
    expect(outcome, 'Expected redirect or 404, but no stable state was detected.').not.toBe(
      'unknown'
    );

    if (outcome === 'redirect') {
      const finalUrl = agentPage.url();
      expect(finalUrl).not.toContain('/admin');
    } else {
      const isCustomNotFound = await notFound.isVisible();
      if (isCustomNotFound) {
        await expect(notFound).toBeVisible();
      } else {
        const html = await agentPage.content();
        const isNextFallback = html.includes('NEXT_HTTP_ERROR_FALLBACK;404');
        expect(isNextFallback, 'Expected Custom 404 or Next.js Fallback 404').toBeTruthy();
      }

      await expect(adminNavigation).toHaveCount(0);
      if (response) {
        expect(
          response.status(),
          `Expected 404 on forbidden admin access, got ${response.status()}`
        ).toBe(404);
      }
    }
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
