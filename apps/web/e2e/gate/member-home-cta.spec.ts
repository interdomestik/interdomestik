// prettier-ignore
import { account, and, db, E2E_PASSWORD, eq, session as authSession, subscriptions, user } from '@interdomestik/database';
import { randomUUID } from 'node:crypto';
import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from '../fixtures/auth.fixture';
import { fixtureLegalAcceptance } from '../fixtures/legal-acceptance.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import en from '../../src/messages/en/dashboard.json';
import mk from '../../src/messages/mk/dashboard.json';
import sq from '../../src/messages/sq/dashboard.json';
import sr from '../../src/messages/sr/dashboard.json';

// prettier-ignore
const VIEWPORTS = [[320, 740], [768, 1024], [1440, 1000]] as const;
const CATALOGS = { de: sq, en, hr: sq, mk, sq, sr } as const;
const portalCopy = (testInfo: TestInfo) => CATALOGS[routes.getLocale(testInfo)].dashboard.portal;

// prettier-ignore
const openPortal = async (page: Page, testInfo: TestInfo) => gotoApp(page, routes.member(testInfo), testInfo, { marker: 'member-dashboard-ready' });

async function expectNoDocumentOverflow(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
}

test.describe('Unified Member Portal', () => {
  test('renders canonical regions and navigation', async ({
    authenticatedPage: page,
  }, testInfo) => {
    await openPortal(page, testInfo);
    const copy = portalCopy(testInfo);
    const portal = page.getByTestId('member-dashboard-ready');
    const regions = portal.locator('section[aria-label]');

    await expect(portal).toHaveCount(1);
    await expect(regions).toHaveCount(2);
    await expect(portal.getByTestId('member-portal-disclaimer')).toHaveCount(1);
    await expect(portal.getByTestId('member-portal-disclaimer')).toHaveText(copy.disclaimer);
    const greeting = copy.home.greeting.split('{name}');
    const heading = portal.getByRole('heading', { level: 1 });
    await expect(heading).toHaveCount(1);
    await expect(heading).toContainText(greeting[0]!.trim());
    const summary = page
      .getByTestId('role-shell')
      .getByTestId('member-home-more')
      .locator('summary')
      .filter({ visible: true });
    await expect(summary).toHaveCount(1);
    await summary.click();
    await expect(regions.nth(0)).toHaveAccessibleName(copy.regions.case.label);
    await expect(regions.nth(1)).toHaveAccessibleName(copy.regions.actions.label);
    expect(
      await portal.evaluate(element => {
        const disclaimer = element.querySelector('[data-testid="member-portal-disclaimer"]');
        const firstRegion = element.querySelector('section[aria-label]');
        return Boolean(
          disclaimer &&
          firstRegion &&
          disclaimer.compareDocumentPosition(firstRegion) & Node.DOCUMENT_POSITION_PRECEDING
        );
      })
    ).toBe(true);
    // The shell navigation and the quick entries both keep their destinations.
    await expect(portal.getByRole('navigation')).toHaveCount(0);
    const navigation = page.getByTestId('role-shell').locator('nav');
    for (const path of ['claims', 'documents', 'membership']) {
      const link = navigation.locator(`a[href="${routes.member(testInfo)}/${path}"]:visible`);
      await expect(link.first()).toBeVisible();
    }
    const help = `/${routes.getLocale(testInfo)}/help-now`;
    await expect(portal.locator(`a[href="${help}"]`)).toBeVisible();
  });

  test('maps actions', async ({ page }, testInfo) => {
    const copy = portalCopy(testInfo);
    const tenantId = testInfo.project.name.includes('mk') ? 'tenant_mk' : 'tenant_ks';
    const subId = `t117b-${testInfo.project.name}-${testInfo.workerIndex}-${testInfo.retry}-${randomUUID()}`;
    const email = `${subId}@example.test`;
    const origin = new URL(String(testInfo.project.use.baseURL)).origin;
    const findMember = () =>
      db.query.user.findFirst({
        columns: { id: true, tenantId: true, email: true, branchId: true },
        where: and(eq(user.email, email), eq(user.tenantId, tenantId)),
      });
    let member: Awaited<ReturnType<typeof findMember>>;
    const where = eq(subscriptions.id, subId);
    // prettier-ignore
    const set = (values: { status: 'active' | 'canceled' | 'past_due' | 'trialing'; cancelAtPeriodEnd?: boolean; gracePeriodEndsAt?: Date | null }) => db.update(subscriptions).set({ cancelAtPeriodEnd: false, gracePeriodEndsAt: null, ...values }).where(where);
    // With no case the way to start is the main button of the task.
    const portal = page.getByTestId('member-dashboard-ready');
    const actions = () => portal.getByTestId('member-start');
    const membership = `${routes.member(testInfo)}/membership`;
    // prettier-ignore
    const state = async (values: Parameters<typeof set>[0], label: string | null, warning: string | null = null, href = routes.memberNewClaim(testInfo)) => {
      await set(values); await page.reload();
      if (label) await expect(actions()).toContainText(label);
      if (warning) await expect(portal.getByTestId('member-membership-access')).toContainText(warning);
      await expect(actions().getByRole('link')).toHaveAttribute('href', new RegExp(`${href}$`));
    };
    try {
      // prettier-ignore
      const signup = await page.request.post(`${origin}/api/auth/sign-up/email`, { data: { email, name: 'T117B lifecycle', onboarding: { mode: 'resolved', tenant: tenantId }, password: E2E_PASSWORD }, headers: { Origin: origin, Referer: `${origin}/register` } });
      if (!signup.ok()) throw new Error(`T117B signup failed: ${await signup.text()}`);
      member = await findMember();
      if (!member) throw new Error('T117B lifecycle member was not created in the expected tenant');
      await fixtureLegalAcceptance('seed', [member]);
      // prettier-ignore
      await db.insert(subscriptions).values({ branchId: member.branchId, id: subId, planId: 'standard', status: 'active', tenantId: member.tenantId, userId: member.id });
      await openPortal(page, testInfo);
      await expect(actions()).toContainText(copy.actions.active);

      await state({ status: 'trialing' }, copy.actions.trialing);
      // prettier-ignore
      await state({ status: 'past_due', gracePeriodEndsAt: new Date(Date.now() + 86_400_000) }, copy.actions.active_in_grace, copy.warnings.active_in_grace);
      // prettier-ignore
      await state({ status: 'past_due', gracePeriodEndsAt: new Date(Date.now() - 86_400_000) }, null, copy.warnings.grace_expired, membership);
      // prettier-ignore
      await state({ status: 'active', cancelAtPeriodEnd: true }, copy.actions.scheduled_cancel, copy.warnings.scheduled_cancel);
      await state({ status: 'canceled' }, null, null, membership);
    } finally {
      await db.delete(subscriptions).where(where);
      if (member) await fixtureLegalAcceptance('clean', [member]);
      const uid = member?.id ?? (await findMember())?.id;
      if (uid) {
        await db.delete(authSession).where(eq(authSession.userId, uid));
        await db.delete(account).where(eq(account.userId, uid));
        await db.delete(user).where(eq(user.id, uid));
      }
    }
  });

  for (const [width, height] of VIEWPORTS) {
    test(`keeps reflow and targets: ${width}`, async ({ authenticatedPage: page }, testInfo) => {
      await page.setViewportSize({ width, height });
      await openPortal(page, testInfo);
      const portal = page
        .getByTestId('role-shell')
        .getByTestId('member-dashboard-ready')
        .filter({ visible: true });
      const more = portal.getByTestId('member-home-more');
      const summary = more.locator(':scope > summary').filter({ visible: true });
      await expect(summary).toHaveCount(1);
      await summary.click();
      const cases = more.getByTestId('member-home-case-list');
      const start = more.getByTestId('member-start').getByRole('link');
      await expect(cases.locator('li,[role="alert"]').first()).toBeVisible();
      await expect(start).toBeVisible();

      // prettier-ignore
      expect(await portal.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      // prettier-ignore
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      // prettier-ignore
      expect(await portal.locator('a:visible').or(summary).evaluateAll(nodes => nodes.every(node => { const box = node.getBoundingClientRect(); return box.height >= 44 && box.width >= 44; }))).toBe(true);

      const membership = more
        .getByTestId('member-membership-access')
        .locator(`a[href="${routes.memberMembership(testInfo)}"]`);
      const help = more.locator(`a[href="/${routes.getLocale(testInfo)}/help-now"]`);
      // More, card, cases, start, help: the keyboard follows the page.
      await summary.focus();
      await page.keyboard.press('Tab');
      await expect(membership).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(cases.getByRole('listitem').first().getByRole('link')).toBeFocused();
      await start.focus();
      await page.keyboard.press('Tab');
      await expect(help).toBeFocused();
    });
  }
});

for (const width of [360, 390, 430]) {
  test.describe(`Member role shell at ${width}px`, () => {
    test.use({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });

    test('keeps navigation, More and account controls reachable without overflow', async ({
      authenticatedPage: page,
    }, testInfo) => {
      await openPortal(page, testInfo);
      await expect(page.getByTestId('dashboard-page-ready')).toBeVisible();

      const bottomNav = page.getByTestId('role-shell-bottom-nav');
      await expect(bottomNav).toBeVisible();
      const memberHome = routes.member(testInfo);
      const primaryPaths = [
        memberHome,
        routes.memberClaims(testInfo),
        routes.memberHelp(testInfo),
        `${memberHome}/documents`,
      ];
      const links = bottomNav.getByRole('link');
      await expect(links).toHaveCount(primaryPaths.length);
      for (const [index, href] of primaryPaths.entries()) {
        await expect(links.nth(index)).toBeVisible();
        await expect(links.nth(index)).toHaveAttribute('href', href);
      }
      const active = bottomNav.locator('a[aria-current="page"]');
      await expect(active).toHaveCount(1);
      await expect(active).toHaveAttribute('href', memberHome);

      // A CSS locator keeps resolving while the modal sheet marks the background aria-hidden.
      const more = bottomNav.locator('button');
      await expect(more).toHaveCount(1);
      const tapTargets = bottomNav.locator('a, button');
      await expect(tapTargets).toHaveCount(primaryPaths.length + 1);
      for (const target of await tapTargets.all()) {
        await expect(target).toBeVisible();
        const box = await target.boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(44);
        expect(box?.height).toBeGreaterThanOrEqual(44);
      }
      await expectNoDocumentOverflow(page);

      await more.click();
      const sheet = page.getByRole('dialog');
      await expect(sheet).toBeVisible();
      await expect(more).toHaveAttribute('aria-expanded', 'true');
      const secondaryPaths = [
        routes.memberMembership(testInfo),
        routes.memberNewClaim(testInfo),
        routes.memberSettings(testInfo),
      ];
      // The dock stays in the sheet, so every member destination is reachable from it.
      const sheetPaths = [...secondaryPaths, ...primaryPaths];
      await expect(sheet.getByRole('link')).toHaveCount(sheetPaths.length);
      for (const href of sheetPaths) {
        await expect(sheet.locator(`a[href="${href}"]`)).toBeVisible();
      }
      await expectNoDocumentOverflow(page);
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      await expect(more).toBeFocused();

      // The phone's header has no account control; the account is in the sheet.
      await expect(page.getByTestId('user-nav')).toHaveCount(0);
      await more.click();
      const account = sheet.getByTestId('sidebar-user-menu-button');
      await expect(account).toBeVisible();
      await account.click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      // The existing account menu's last item is Logout; inspect it without revoking shared state.
      const logoutRow = menu.getByRole('menuitem').last();
      await expect(logoutRow).toBeVisible();
      // The menu opens with a zoom-in-95 animation; measure the settled row.
      await expect
        .poll(async () => (await logoutRow.boundingBox())?.height ?? 0)
        .toBeGreaterThanOrEqual(44);
      await expectNoDocumentOverflow(page);
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
    });
  });
}
