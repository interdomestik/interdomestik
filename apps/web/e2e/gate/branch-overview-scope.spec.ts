import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from '../fixtures/auth.fixture';
import { getProjectUrlInfo, ipForRole } from '../fixtures/auth.project';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { withBranchOverviewScopeFixture } from './branch-overview-scope.fixture';
import { isMkGateProject } from './gate-project-identity';
import { requireSeededHost, signInAs } from './nine-role-actor';
import { isLocalOfficeHttpUrl } from './office-mk-document.fixture';

async function signIn(
  page: Page,
  info: TestInfo,
  credentials: { email: string; password: string },
  role: 'admin' | 'branch_manager'
): Promise<void> {
  const { origin } = getProjectUrlInfo(info, null);
  await page.context().clearCookies();
  const response = await page.request.post(`${origin}/api/auth/sign-in/email`, {
    data: credentials,
    headers: {
      Origin: origin,
      'x-forwarded-for': ipForRole(role),
      ...info.project.use.extraHTTPHeaders,
    },
  });
  expect(response.ok()).toBeTruthy();
}

async function expectKpi(page: Page, testId: string, value: number): Promise<void> {
  await expect(page.locator(`[data-testid="${testId}"]:visible`).locator('span').last()).toHaveText(
    String(value)
  );
}

async function expectBranchTitle(page: Page, name: string): Promise<void> {
  await expect(
    page
      .locator('[data-testid="dashboard-page-ready"]:visible')
      .getByTestId('branch-dashboard-title')
  ).toHaveText(name);
}

async function clickDisclosure(page: Page, testId: string): Promise<void> {
  const summary = page
    .getByTestId('role-shell')
    .getByTestId(testId)
    .locator('summary')
    .filter({ visible: true });
  await expect(summary).toHaveCount(1);
  await summary.click();
}

function profilePath(info: TestInfo, id: string, tenantId?: string): string {
  const url = `${routes.adminUsers(info)}/${encodeURIComponent(id)}`;
  return tenantId ? `${url}?${new URLSearchParams({ tenantId })}` : url;
}

async function expectProfile(
  page: Page,
  info: TestInfo,
  id: string,
  allowed: boolean,
  tenantId?: string
) {
  await gotoApp(page, profilePath(info, id, tenantId), info, {
    marker: allowed ? 'role-shell' : 'not-found-page',
  });
  const heading = page.getByRole('heading', { name: id, exact: true });
  if (allowed) {
    await expect(heading).toBeVisible();
    return;
  }
  const boundary = page.getByTestId('not-found-page').filter({ visible: true });
  await expect(boundary).toBeVisible();
  await expect(boundary).toHaveAttribute('data-not-found-scope', 'locale-not-found');
  await expect(heading).toHaveCount(0);
}

test.describe('S2 branch overview scope protection', () => {
  test('mounted overview and branch query preserve branch scope and tenant-admin baseline', async ({
    page,
  }, info) => {
    const { origin } = getProjectUrlInfo(info, null);
    await withBranchOverviewScopeFixture(info.project.name, origin, async fixture => {
      await signIn(
        page,
        info,
        { email: fixture.branchManager.email, password: fixture.password },
        'branch_manager'
      );

      await gotoApp(page, routes.admin(info), info, { marker: 'branch-dashboard-title' });
      await expect(page).toHaveURL(
        new RegExp(`/admin/branches/${encodeURIComponent(fixture.branches.own.id)}$`)
      );
      await expectBranchTitle(page, fixture.branches.own.name);

      await expectKpi(page, 'branch-kpi-open-claims', 1);
      await expectKpi(page, 'branch-kpi-cash-pending', 0);
      await expectKpi(page, 'branch-kpi-sla-breaches', 1);
      await clickDisclosure(page, 'branch-home-operational');
      await expectKpi(page, 'branch-kpi-total-agents', 1);
      await expectKpi(page, 'branch-kpi-total-members', 1);
      await clickDisclosure(page, 'branch-home-pipeline');
      await expect(
        page.locator('[data-testid="branch-pipeline-submitted"]:visible').locator('span').last()
      ).toHaveText('1');

      await clickDisclosure(page, 'branch-home-agent-health');
      const agentRow = page.locator('tr:visible').filter({
        has: page.getByText(fixture.agent.name, { exact: true }),
      });
      await expect(agentRow.getByRole('cell').nth(2)).toHaveText('1');
      await expect(agentRow.getByRole('cell').nth(3)).toHaveText('-');
      await expect(agentRow.getByRole('cell').nth(4)).toHaveText('1');

      const staffRow = page
        .getByTestId('role-shell')
        .getByTestId('branch-home-person')
        .filter({
          has: page.getByText(fixture.staffName, { exact: true }),
        });
      await expect(staffRow.getByTestId('branch-home-person-load')).toHaveText('1');

      for (const deniedBranch of [fixture.branches.sibling, fixture.branches.foreign]) {
        await gotoApp(page, routes.adminBranchDetail(deniedBranch.id, info), info, {
          marker: 'branch-dashboard-title',
        });
        await expect(page).toHaveURL(
          new RegExp(`/admin/branches/${encodeURIComponent(fixture.branches.own.id)}$`)
        );
        await expectBranchTitle(page, fixture.branches.own.name);
        await expect(page.locator('body')).not.toContainText(deniedBranch.name);
        await expect(page.getByTestId('create-branch-button')).toHaveCount(0);
        await expect(page.getByTestId('branch-actions-trigger')).toHaveCount(0);
      }

      await signIn(
        page,
        info,
        { email: fixture.tenantAdmin.email, password: fixture.password },
        'admin'
      );
      const issuedSession = await page.request.get(`${origin}/api/auth/get-session`, {
        headers: info.project.use.extraHTTPHeaders,
      });
      expect(issuedSession.status()).toBe(200);
      const { user: issuedUser } = await issuedSession.json();
      expect(issuedUser).toMatchObject({ tenantId: fixture.tenantId, role: 'tenant_admin' });
      expect(issuedUser.accessTenantId ?? issuedUser.tenantId).toBe(fixture.tenantId);
      await gotoApp(page, routes.admin(info), info, { marker: 'admin-home-ready' });
      await expect(page).toHaveURL(/\/admin\/overview$/);

      await clickDisclosure(page, 'admin-home-summary');
      const visibleBranchRows = page.locator('[data-testid="admin-overview-branch-row"]:visible');
      const ownBranchRow = visibleBranchRows.filter({
        has: page.getByText(fixture.branches.own.name, { exact: true }),
      });
      const siblingBranchRow = visibleBranchRows.filter({
        has: page.getByText(fixture.branches.sibling.name, { exact: true }),
      });
      await expect(ownBranchRow).toHaveCount(1);
      await expect(ownBranchRow.locator('span').last()).toHaveText('1');
      await expect(siblingBranchRow).toHaveCount(1);
      await expect(siblingBranchRow.locator('span').last()).toHaveText('2');
      await expect(page.locator('body')).not.toContainText(fixture.branches.foreign.name);

      await signIn(
        page,
        info,
        { email: fixture.missingBranchManager.email, password: fixture.password },
        'branch_manager'
      );
      await gotoApp(page, routes.admin(info), info, { marker: 'not-found-page' });
      await expect(page).toHaveURL(/\/admin\/overview$/);
      await expect(page).not.toHaveURL(/\/admin\/branches\/(null|undefined)$/);
      await expect(page.locator('[data-testid="not-found-page"]:visible')).toBeVisible();

      await gotoApp(page, routes.adminBranchDetail(fixture.branches.own.id, info), info, {
        marker: 'not-found-page',
      });
      await expect(page).toHaveURL(
        new RegExp(`/admin/branches/${encodeURIComponent(fixture.branches.own.id)}$`)
      );
      await expect(page.locator('[data-testid="not-found-page"]:visible')).toBeVisible();
    });
  });

  test('branch manager reads the own-branch profile while tenant admin is scoped to its tenant', async ({
    page,
  }, info) => {
    const { origin } = getProjectUrlInfo(info, null);
    await withBranchOverviewScopeFixture(info.project.name, origin, async fixture => {
      const { own, sibling, foreign } = fixture.profiles;
      await signIn(
        page,
        info,
        { email: fixture.branchManager.email, password: fixture.password },
        'branch_manager'
      );
      await expectProfile(page, info, own.id, true);
      await expectProfile(page, info, sibling.id, false);
      await expectProfile(page, info, foreign.id, false);

      await signIn(
        page,
        info,
        { email: fixture.missingBranchManager.email, password: fixture.password },
        'branch_manager'
      );
      await expectProfile(page, info, own.id, false);

      await signIn(
        page,
        info,
        { email: fixture.tenantAdmin.email, password: fixture.password },
        'admin'
      );
      await expectProfile(page, info, sibling.id, true);
      await expectProfile(page, info, foreign.id, false);
    });
  });

  test('mobile MK profiles honor only a super admin’s active tenant selection', async ({
    page,
  }, info) => {
    requireSeededHost(info, isMkGateProject, 120_000);
    const { origin } = getProjectUrlInfo(info, null);
    info.skip(!isLocalOfficeHttpUrl(origin), 'Hosted checks read only pre-provisioned fixtures');
    await page.setViewportSize({ width: 393, height: 852 });
    await withBranchOverviewScopeFixture(info.project.name, origin, async fixture => {
      const { own, foreign } = fixture.profiles;
      const { foreignTenantId } = fixture;

      await signInAs(page, info, 'MK_ADMIN', '10.0.78.11');
      await expectProfile(page, info, own.id, true, foreignTenantId);
      await expectProfile(page, info, foreign.id, false, foreignTenantId);

      await signInAs(page, info, 'SUPER_ADMIN', '10.0.78.12');
      await expectProfile(page, info, own.id, true);
      await expectProfile(page, info, foreign.id, false);
      await expectProfile(page, info, foreign.id, true, foreignTenantId);
      await expectProfile(page, info, own.id, false, foreignTenantId);

      await fixture.deactivateForeignTenant();
      await expectProfile(page, info, own.id, true, foreignTenantId);
      await expectProfile(page, info, foreign.id, false, foreignTenantId);
    });
  });
});
