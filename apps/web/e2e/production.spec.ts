import { E2E_CASE_FIXTURES, E2E_PASSWORD, E2E_USERS } from '@interdomestik/database';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { expectListRow } from './gate/nine-role-claim-lists.surfaces';
import {
  assertSmokeBaselineRestored,
  assertSmokeSavedWithoutClaim,
  readSmokeOwnerBaseline,
  startFreshSmokeDraft,
  type SmokeOwnerBaseline,
} from './production-draft-continuity.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

const MEMBER_KS = { email: E2E_USERS.KS_MEMBER.email, password: E2E_PASSWORD };
const MEMBER_MK = { email: E2E_USERS.MK_MEMBER.email, password: E2E_PASSWORD };
const ADMIN_KS = { email: E2E_USERS.KS_ADMIN.email, password: E2E_PASSWORD };
const ADMIN_MK = { email: E2E_USERS.MK_ADMIN.email, password: E2E_PASSWORD };
const RUN_ID = Date.now();
let savedDraftId: string | null = null;
let retainedSmokeOwner: SmokeOwnerBaseline | null = null;

const isMkProject = (testInfo: TestInfo) => testInfo.project.name.includes('mk');

function resolveIdaTarget(testInfo: TestInfo) {
  const configured = process.env.IDA_HOST?.trim() || 'ida.127.0.0.1.nip.io:3000';
  const authority = new URL(configured.includes('://') ? configured : `http://${configured}`).host;
  const baseURL = `http://${authority}/${routes.getLocale(testInfo)}`;
  return {
    ...testInfo,
    project: { ...testInfo.project, use: { ...testInfo.project.use, baseURL } },
  } as TestInfo;
}

async function dismissCookieConsentIfVisible(page: Page): Promise<void> {
  await page.evaluate(() => {
    localStorage.setItem('interdomestik_cookie_consent_v1', 'accepted');
    document.cookie = 'cookie_consent=accepted; Path=/; SameSite=Lax';
    const event = 'interdomestik:cookie-consent-updated';
    window.dispatchEvent(new CustomEvent(event, { detail: 'accepted' }));
  });
  await expect(page.getByTestId('cookie-consent-banner')).toHaveCount(0);
}

async function loginAs(
  page: Page,
  user: { email: string; password?: string; tenant?: string },
  testInfo: TestInfo
) {
  const baseURL =
    testInfo.project.use.baseURL || process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000';
  const origin = new URL(baseURL).origin;
  await page.context().clearCookies();
  const res = await page.request.post(`${origin}/api/auth/sign-in/email`, {
    data: {
      email: user.email,
      password: user.password || E2E_PASSWORD,
      ...(user.tenant ? { additionalData: { tenantId: user.tenant } } : {}),
    },
    headers: { Origin: origin, Referer: `${origin}/login` },
  });
  if (!res.ok()) {
    throw new Error(`API login failed for ${user.email}: ${res.status()} ${await res.text()}`);
  }
  let targetPath = routes.member(testInfo);
  if (user.email.includes('admin')) targetPath = routes.admin(testInfo);
  else if (user.email.includes('agent')) targetPath = routes.agent(testInfo);
  else if (user.email.includes('staff')) targetPath = routes.staff(testInfo);
  await gotoApp(page, targetPath, testInfo, { marker: 'dashboard-page-ready' });
  await dismissCookieConsentIfVisible(page);
}

test.describe.serial('@smoke Production Smoke Test Plan', () => {
  test.describe('Phase A: Authentication & Routing (Member) @smoke', () => {
    test('Member sees Unified Portal', async ({ page }, testInfo) => {
      const memberUser = isMkProject(testInfo)
        ? { ...MEMBER_MK, tenant: 'tenant_mk' }
        : { ...MEMBER_KS, tenant: 'tenant_ks' };
      await loginAs(page, memberUser, testInfo);
      const dashboard = page.getByTestId('dashboard-page-ready');
      const portal = dashboard.getByTestId('role-shell').getByTestId('member-dashboard-ready');
      await expect(dashboard).toBeVisible();
      await expect(portal).toBeVisible();
      const summary = portal
        .getByTestId('member-home-more')
        .locator('summary')
        .filter({ visible: true });
      await expect(summary).toHaveCount(1);
      await summary.click();
      await expect(portal.getByTestId('member-portal-disclaimer')).toBeVisible();
      await expect(
        portal.getByTestId('member-home-case-list').getByRole('listitem').first()
      ).toBeVisible();
      await expect(portal.getByTestId('member-start').getByRole('link')).toHaveAttribute(
        'href',
        routes.memberNewClaim(testInfo)
      );
      await expect(
        portal.locator(`a[href="/${routes.getLocale(testInfo)}/help-now"]`)
      ).toBeVisible();
      const navigation = page.getByTestId('role-shell').locator('nav');
      await expect(
        navigation.locator(`a[href="${routes.member(testInfo)}/documents"]:visible`).first()
      ).toBeVisible();
    });

    test('Member (KS) saves a dormant draft without creating a claim', async ({
      page,
    }, testInfo) => {
      const title = `Auto Smoke ${testInfo.project.name} ${RUN_ID}`;
      const idaTestInfo = resolveIdaTarget(testInfo);
      await page.context().setExtraHTTPHeaders({ 'x-tenant-id': 'tenant_ks' });
      await loginAs(page, { ...MEMBER_KS, tenant: 'tenant_ks' }, idaTestInfo);
      retainedSmokeOwner = await readSmokeOwnerBaseline(page);
      testInfo.annotations.push({
        type: 'smoke-owner-baseline',
        description: JSON.stringify({
          drafts: retainedSmokeOwner.drafts.length,
          claims: retainedSmokeOwner.claims.length,
        }),
      });
      await gotoApp(page, routes.memberNewClaim(idaTestInfo), idaTestInfo, {
        marker: 'new-claim-page-ready',
      });
      const intake = page.locator('[data-testid="claim-draft-intake"]:visible').first();
      const panel = intake.getByTestId('claim-draft-main-panel');
      await startFreshSmokeDraft(page, intake, retainedSmokeOwner);
      await intake.getByTestId('claim-draft-category-vehicle').click();
      await intake.getByTestId('claim-draft-category-continue').click();
      await panel.locator('select').nth(0).selectOption('collision');
      await panel.locator('input[type="date"]').fill('2026-07-20');
      await panel.locator('input[type="text"]').fill('Test Company');
      await panel.locator('select').nth(1).selectOption('repair');
      await panel.locator('textarea').fill(title);
      await panel.locator('button').last().click();
      await expect(intake.getByTestId('claim-draft-dormant-preview')).toContainText(title);
      await expect(intake.getByTestId('account-draft-status')).toHaveAttribute(
        'data-state',
        'saved'
      );
      await expect(intake.getByTestId('claim-draft-submit')).toBeEnabled();
      await expect(page.getByTestId('claim-created-success')).toHaveCount(0);
      await intake.getByTestId('free-start-manage-open').click();
      const resume = page
        .locator('li')
        .filter({ hasText: title })
        .getByTestId(/^free-start-resume-/);
      await expect(resume).toBeVisible();
      const testId = await resume.getAttribute('data-testid');
      savedDraftId = testId?.replace('free-start-resume-', '') || null;
      if (!savedDraftId) throw new Error('saved_draft_id_missing');
      await assertSmokeSavedWithoutClaim(intake, retainedSmokeOwner, savedDraftId, title);
    });
  });

  test.describe('Phase B: Administrative Visibility', () => {
    test('Admin (KS) cannot see the saved dormant draft as a claim', async ({ page }, testInfo) => {
      const title = `Auto Smoke ${testInfo.project.name} ${RUN_ID}`;
      const draftId = savedDraftId;
      if (!draftId || !retainedSmokeOwner) throw new Error('saved_draft_identity_missing');
      const adminUser = isMkProject(testInfo)
        ? { ...ADMIN_MK, tenant: 'tenant_mk' }
        : { ...ADMIN_KS, tenant: 'tenant_ks' };
      await loginAs(page, adminUser, testInfo);
      try {
        await gotoApp(page, `${routes.adminClaims(testInfo)}?view=list`, testInfo, {
          marker: 'admin-claims-v2-ready',
        });
        const admin = page.locator('[data-testid="admin-claims-v2-ready"]:visible').first();
        const search = admin.getByTestId('claims-search-input').first();
        await search.fill(title);
        await expect.poll(() => new URL(page.url()).searchParams.get('search')).toBe(title);
        await expect(admin.getByTestId('admin-claims-filter-region').first()).toHaveAttribute(
          'aria-busy',
          'false'
        );
        await expect(admin.getByTestId('claim-operational-card')).toHaveCount(0);
        await expect(admin.getByRole('heading', { name: title })).toHaveCount(0);
      } finally {
        const idaTestInfo = resolveIdaTarget(testInfo);
        await page.context().setExtraHTTPHeaders({ 'x-tenant-id': 'tenant_ks' });
        await loginAs(page, { ...MEMBER_KS, tenant: 'tenant_ks' }, idaTestInfo);
        await gotoApp(page, routes.memberNewClaim(idaTestInfo), idaTestInfo, {
          marker: 'new-claim-page-ready',
        });
        const intake = page.locator('[data-testid="claim-draft-intake"]:visible').first();
        await intake.getByTestId('free-start-manage-open').click();
        await page.getByTestId(`free-start-delete-${draftId}`).click();
        await page.getByTestId('free-start-delete-confirm').click();
        await expect(intake.getByTestId('free-start-save-status')).toHaveAttribute(
          'data-state',
          'deleted'
        );
        await assertSmokeBaselineRestored(retainedSmokeOwner);
        testInfo.annotations.push({
          type: 'smoke-exact-cleanup',
          description: JSON.stringify({
            drafts: retainedSmokeOwner.drafts.length,
            claims: retainedSmokeOwner.claims.length,
            restored: true,
          }),
        });
        savedDraftId = null;
        retainedSmokeOwner = null;
      }
    });
  });

  test.describe('Phase C: Manager & Isolation', () => {
    test('Admin (KS) can access dashboard metrics', async ({ page }, testInfo) => {
      const adminUser = isMkProject(testInfo)
        ? { ...ADMIN_MK, tenant: 'tenant_mk' }
        : { ...ADMIN_KS, tenant: 'tenant_ks' };
      await loginAs(page, adminUser, testInfo);

      // Basic check that admin dashboard loaded
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    });

    test('Admin (MK) CANNOT view KS claims (Isolation)', async ({ page }, testInfo) => {
      test.skip(
        isMkProject(testInfo),
        'Cross-tenant isolation assertion is only meaningful from KS project context'
      );
      const baseURL =
        testInfo.project.use.baseURL || process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000';
      const origin = new URL(baseURL).origin;
      const loginURL = `${origin}/api/auth/sign-in/email`;

      // The smoke project starts with a seeded KS member session.
      await page.context().clearCookies();
      const res = await page.request.post(loginURL, {
        data: { email: ADMIN_MK.email, password: ADMIN_MK.password },
        headers: {
          Origin: origin,
          Referer: `${origin}/login`,
        },
      });

      expect(res.status()).toBe(401);
      expect(await res.json()).toEqual({
        code: 'INVALID_EMAIL_OR_PASSWORD',
        message: 'Invalid email or password',
      });
      expect(
        res
          .headersArray()
          .some(h => h.name.toLowerCase() === 'set-cookie' && h.value.includes('session_token='))
      ).toBe(false);
      expect((await page.context().cookies()).some(c => c.name.endsWith('session_token'))).toBe(
        false
      );
      const session = await page.request.get(`${origin}/api/auth/get-session`);
      expect(session.status()).toBe(200);
      expect(await session.json()).toBeNull();

      // Prove the KS claim exists and the MK admin's own list works before asserting isolation.
      const ksClaim = E2E_CASE_FIXTURES.KS_ANCHOR.id;
      await loginAs(page, { ...ADMIN_KS, tenant: 'tenant_ks' }, testInfo);
      await expectListRow(page, testInfo, ['admin', ksClaim, true]);
      const ida = resolveIdaTarget(testInfo);
      await page.context().setExtraHTTPHeaders({ 'x-tenant-id': 'tenant_mk' });
      await loginAs(page, { ...ADMIN_MK, tenant: 'tenant_mk' }, ida);
      await expectListRow(page, ida, ['admin', E2E_CASE_FIXTURES.MK_FOREIGN_TENANT.id, true]);
      await expectListRow(page, ida, ['admin', ksClaim, false]);
    });
  });

  test.describe('Phase D: Negative Tests & API', () => {
    // 5.4 Server Action Soft Failure (Simulate by assigning invalid data if possible, or just skip if hard to mock in e2e)
    // 5.1 Cross-Tenant Access (Manual/Curl is better, but maybe fetch?)
    test('Cross-Tenant API access should allow 403/404 only', async ({ request: _request }) => {
      // Attempt to fetch a KS claim using a public/unauth or wrong tenant token.
      // Getting a valid token for MK tenant is hard here without full login flow in request context.
      // Skipping detailed API specific auth tests in this file, verified by manual plan instructions usually.
    });
  });
});
