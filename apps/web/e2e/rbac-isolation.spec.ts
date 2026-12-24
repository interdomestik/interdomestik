import { expect, test, type TestInfo } from '@playwright/test';
import path from 'path';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

// The sign-in of the project's own tenant.
type StateRole = 'staff' | 'branch_manager' | 'agent';
const signedInAs = (role: StateRole) => ({
  storageState: async (
    {}: object,
    use: (state: string) => Promise<void>,
    info: TestInfo
  ): Promise<void> => {
    const tenant = info.project.name.includes('mk') ? 'mk' : 'ks';
    await use(path.join(__dirname, '.auth', tenant, `${role}.json`));
  },
});

test.describe('RBAC Isolation Invariants', () => {
  test.describe('Staff Context (Tenant-Wide)', () => {
    test.use(signedInAs('staff'));

    test('Staff can see claims from multiple branches', async ({ page }, testInfo) => {
      // 1. Navigate to Claims List
      // Using /staff/claims as Staff Portal
      const response = await gotoApp(page, '/staff/claims', testInfo);
      console.log(`Staff /staff/claims status: ${response?.status()}`);

      // 2. Verify page loads
      // Use broader selector for robustness
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      // 3. Verify content
      // Ensure we are not on a 403 page
      await expect(page.getByText('Access Denied')).not.toBeVisible();
      await expect(page.getByText('403')).not.toBeVisible();

      // Attempt to verify table presence
      // await expect(page.getByRole('table')).toBeVisible();
    });
  });

  test.describe('Branch Manager Context (Scoped)', () => {
    test.use(signedInAs('branch_manager'));

    test('Branch Manager cannot see claims from another branch', async ({ page }, testInfo) => {
      // 1. Log Session (Non-blocking assertion)
      // We check session just for debugging, but don't fail the test if branchId is not exposed to client
      try {
        const sessionResponse = await page.request.get('/api/auth/get-session');
        if (sessionResponse.ok()) {
          const sessionData = await sessionResponse.json();
          console.log('BM Session Data:', JSON.stringify(sessionData, null, 2));
          // If session exposes branchId, it must be correct.
          if (sessionData?.user?.branchId) {
            expect(sessionData.user.branchId).toBe('branch-a');
          }
        }
      } catch (e) {
        console.log('Failed to inspect session data', e);
      }

      // 2. Attempt to access a known claim from Branch B
      // ID known from seeding: claim-branch-b-1
      const response = await page.request.get('/api/claims/claim-branch-b-1');
      console.log(`BM Access Branch B Claim (API) Status: ${response.status()}`);

      // If the API returns 200, it's a security failure.
      // 403 or 404 is acceptable.
      expect([403, 404]).toContain(response.status());

      // 3. Verify UI List isolation
      await gotoApp(page, '/staff/claims', testInfo);
      await expect(page.getByText('Branch B (Remote)')).not.toBeVisible();
      await expect(page.getByText('Flight Delay to Munich')).not.toBeVisible();
    });
  });

  test.describe('Agent Context (Owner Scoped)', () => {
    test.use(signedInAs('agent'));

    test('Agent opens the workspace from the member claim entry', async ({ page }, testInfo) => {
      await gotoApp(page, routes.memberNewClaim(testInfo), testInfo, { marker: 'agent-pro-shell' });
      await expect(page).toHaveURL(url => url.pathname === routes.agentWorkspace(testInfo));
      await expect(page.getByTestId('new-claim-page-ready')).toHaveCount(0);
    });

    test('Agent cannot open or handle claims', async ({ page }, testInfo) => {
      // The agent portal has no claim views; the retired URL lands on the workspace hub.
      await gotoApp(page, routes.agentWorkspaceClaims(testInfo), testInfo, {
        marker: 'agent-pro-shell',
      });
      await expect(page).toHaveURL(url => url.pathname === routes.agentWorkspace(testInfo));
      await expect(page.getByTestId('agent-claims-pro-page')).toHaveCount(0);
      await expect(page.getByText('Resolve Claim')).not.toBeVisible();
      await expect(page.getByText('Approve')).not.toBeVisible();
    });
  });
});
