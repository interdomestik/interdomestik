import {
  account,
  and,
  db,
  E2E_PASSWORD,
  E2E_USERS,
  eq,
  session,
  subscriptions,
  user,
} from '@interdomestik/database';
import { randomUUID } from 'node:crypto';
import dashboard from '../src/messages/en/dashboard.json';
import nav from '../src/messages/en/nav.json';
import services from '../src/messages/en/servicesPage.json';
import { expect, test } from './fixtures/auth.fixture';
import { getTenantFromTestInfo } from './fixtures/auth.project';
import { declineCookies } from './fixtures/cookie-choice';
import { fixtureLegalAcceptance } from './fixtures/legal-acceptance.fixture';
import { requireOfficeDatabase } from './gate/office-mk-document.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';
import { settledRegion } from './utils/settled-region';

const firstName = 'Journey';
const name = `${firstName} Member`;

test.describe('End-to-End User Journey', () => {
  test('Guest -> Services -> Login -> Dashboard -> Start Claim', async ({ page }, testInfo) => {
    const origin = new URL(String(testInfo.project.use.baseURL)).origin;
    requireOfficeDatabase(origin);
    const tenantId = (
      getTenantFromTestInfo(testInfo) === 'mk' ? E2E_USERS.MK_MEMBER : E2E_USERS.KS_MEMBER
    ).tenantId;
    const id = `nightly-journey-${randomUUID()}`;
    const email = `${id}@example.test`;
    const findMember = () =>
      db.query.user.findFirst({
        columns: { id: true, email: true, branchId: true },
        where: and(eq(user.tenantId, tenantId), eq(user.email, email)),
      });

    await page.context().clearCookies();
    await gotoApp(page, routes.home('en'), testInfo, { marker: 'public-entry-hero' });
    await expect(page).toHaveTitle(/Interdomestik/);
    await page.setViewportSize({ width: 390, height: 844 });
    await declineCookies(page);
    await page
      .getByTestId('public-mobile-nav')
      .getByRole('link', { name: nav.nav.services, exact: true })
      .click();
    await expect(page).toHaveURL(url => url.pathname === routes.services('en'));
    const servicesHeading = page.getByRole('heading', {
      level: 1,
      name: services.servicesPage.hero.title,
      exact: true,
    });
    await expect(servicesHeading).toBeVisible();
    const servicesFrame = page
      .locator('div:has(> [data-testid="public-header"])')
      .filter({ has: servicesHeading, visible: true });
    const login = servicesFrame
      .getByTestId('public-header')
      .filter({ visible: true })
      .getByTestId('public-auth-action');
    await expect(login).toHaveCount(1);
    await expect(login).toHaveAttribute('href', routes.login('en'));
    await login.click();
    await expect(page).toHaveURL(url => url.pathname === routes.login('en'));

    try {
      const signup = await page.request.post(`${origin}/api/auth/sign-up/email`, {
        data: {
          email,
          name,
          onboarding: { mode: 'resolved', tenant: tenantId },
          password: E2E_PASSWORD,
        },
        headers: { Origin: origin, Referer: `${origin}/register` },
      });
      expect(signup.ok()).toBe(true);
      const member = await findMember();
      if (!member) throw new Error('Missing synthetic journey member');
      await fixtureLegalAcceptance('seed', [{ ...member, tenantId }]);
      await db.insert(subscriptions).values({
        id,
        branchId: member.branchId,
        planId: 'standard',
        status: 'active',
        tenantId,
        userId: member.id,
      });
      await page.context().clearCookies();
      const signIn = await page.request.post(`${origin}/api/auth/sign-in/email`, {
        data: { email, password: E2E_PASSWORD },
        headers: { Origin: origin, Referer: `${origin}${routes.login('en')}` },
      });
      expect(signIn.ok()).toBe(true);
      await gotoApp(page, routes.member('en'), testInfo, { marker: 'member-dashboard-ready' });
      await expect(page).toHaveURL(url => url.pathname === routes.member('en'));
      const portal = await settledRegion(page, 'member-dashboard-ready');
      const copy = dashboard.dashboard.portal;
      await expect(
        portal.getByRole('heading', {
          level: 1,
          name: copy.home.greeting.replace('{name}', firstName),
          exact: true,
        })
      ).toBeVisible();
      const home = portal.getByTestId('member-home-view');
      await expect(home.getByRole('heading', { name: copy.home.none, exact: true })).toBeVisible();
      const start = home.getByTestId('member-start').filter({ visible: true }).getByRole('link');
      await expect(start).toHaveAttribute('href', routes.memberNewClaim('en'));
      await start.click();
      await expect(page).toHaveURL(url => url.pathname === routes.memberNewClaim('en'));
      const intake = await settledRegion(page, 'claim-draft-intake');
      await expect(intake.getByTestId('claim-draft-main-panel')).toBeVisible();
      await expect(intake.getByTestId('claim-draft-category-vehicle')).toBeEnabled();
    } finally {
      const member = await findMember();
      if (member) {
        await db.delete(subscriptions).where(eq(subscriptions.id, id));
        await fixtureLegalAcceptance('clean', [{ ...member, tenantId }]);
        await db.delete(session).where(eq(session.userId, member.id));
        await db.delete(account).where(eq(account.userId, member.id));
        await db.delete(user).where(eq(user.id, member.id));
      }
    }
  });
});
