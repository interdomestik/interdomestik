import type { Page } from '@playwright/test';

import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { initializeConsent } from '../utils/consent';
import { gotoApp } from '../utils/navigation';
import { openStaffCaseRow } from './staff-case-disclosures';
import {
  acceptElsewhere,
  isMk,
  isRead,
  withRefreshFixture,
} from './tenant-cookie-action-refresh.fixture';
import {
  controlRouterReads,
  openStaffCase,
  visible,
  watchRouteReads,
} from './tenant-cookie-navigation.fixture';

/** Reads the messages with the panel's button and returns the headers of that action's answer. */
async function readMessages(page: Page, onAnswer?: () => void) {
  const panel = visible(page.getByTestId('role-shell').getByTestId('messaging-panel'));
  await expect(panel).toHaveAttribute('aria-busy', 'false');
  const [response] = await Promise.all([
    page.waitForResponse(
      answer =>
        answer.request().method() === 'POST' && Boolean(answer.request().headers()['next-action'])
    ),
    panel.getByTestId('messaging-refresh').click(),
  ]);
  expect(response.ok()).toBe(true);
  const headers = await response.allHeaders();
  onAnswer?.();
  await expect(panel).toHaveAttribute('aria-busy', 'false');
  return { cookie: headers['set-cookie'], revalidated: headers['x-action-revalidated'] };
}

test.describe('tenant cookie on server actions', () => {
  test('one action reads no route again, a wrong cookie is corrected, a page load renews', async ({
    staffPage: page,
  }, info) => {
    await withRefreshFixture(info, async ({ claimId }) => {
      await openStaffCase(page, info, claimId);
      const origin = new URL(page.url()).origin;
      const tenant = isMk(info) ? 'tenant_mk' : 'tenant_ks';
      const tenantCookie = async () =>
        (await page.context().cookies(origin)).find(cookie => cookie.name === 'tenantId');
      const reads = watchRouteReads(page);
      const router = await controlRouterReads(page);

      // The router handles answers in order: a read caused by the first comes before the second.
      expect(await readMessages(page)).toEqual({ cookie: undefined, revalidated: undefined });
      expect(await readMessages(page)).toEqual({ cookie: undefined, revalidated: undefined });
      expect(reads).toEqual([]);

      const loaded = await tenantCookie();
      expect(loaded?.value).toBe(tenant);
      await router.pause();
      await page.context().addCookies([{ ...loaded!, value: 'tenant_other' }]);
      const corrected = await readMessages(page, router.resume);
      expect(corrected.cookie).toContain(`tenantId=${tenant};`);
      expect(corrected.revalidated).toBe('1');
      await expect.poll(() => reads.length).toBeGreaterThan(0);
      await router.pause();
      const afterCorrection = await tenantCookie();
      expect(afterCorrection?.value).toBe(tenant);

      expect(await readMessages(page)).toEqual({ cookie: undefined, revalidated: undefined });
      expect((await tenantCookie())?.expires).toBe(afterCorrection!.expires);
      router.resume();
      await page.unrouteAll({ behavior: 'wait' });
      await page.reload();
      expect((await tenantCookie())!.expires).toBeGreaterThan(afterCorrection!.expires);
      const panel = page.getByTestId('role-shell').getByTestId('messaging-panel');
      await openStaffCaseRow(panel);
      await expect(visible(panel)).toHaveCount(1);
    });
  });

  test('a support request taken by a colleague leaves the open state after the refusal', async ({
    staffPage: page,
  }, info) => {
    await withRefreshFixture(info, async ({ handoffSubject }) => {
      await initializeConsent(page);
      const queue = `${routes.staffSupportHandoffs(info)}?search=${handoffSubject}`;
      await gotoApp(page, queue, info, { marker: 'staff-page-ready' });
      const row = visible(
        page.getByTestId('staff-support-handoffs-row').filter({ hasText: handoffSubject })
      );
      const accept = row.getByTestId('staff-support-handoff-accept');
      await expect(accept).toBeVisible();
      await acceptElsewhere(handoffSubject);
      await accept.click();
      await expect(accept).toHaveCount(0);
    });
  });

  test('a follow-up completed in another tab disappears after the refusal', async ({
    agentPage: page,
  }, info) => {
    await withRefreshFixture(info, async ({ leadId }) => {
      const other = await page.context().newPage();
      const open = async (tab: Page) => {
        await initializeConsent(tab);
        await gotoApp(tab, `/agent/leads/${leadId}`, info, { marker: 'agent-lead-detail-ready' });
        const card = visible(tab.getByTestId('agent-lead-follow-up-card'));
        return {
          complete: card.getByTestId('agent-lead-complete-follow-up'),
          schedule: card.getByTestId('agent-lead-schedule-follow-up'),
        };
      };
      const first = await open(page);
      await first.schedule.click();
      await expect(first.complete).toBeVisible();
      const second = await open(other);
      await second.complete.click();
      await expect(second.schedule).toBeVisible();

      await expect(first.complete).toBeVisible();
      await first.complete.click();
      await expect(first.schedule).toBeVisible();
    });
  });

  for (const loadedAhead of [false, true]) {
    const list = loadedAhead ? 'user list loaded ahead by the menu' : 'searched user list';
    test(`the unread badge of the ${list} is gone after reading and going back`, async ({
      adminPage: page,
    }, info) => {
      await withRefreshFixture(info, async ({ claimId, email, memberId, messageId }) => {
        await initializeConsent(page);
        const users = routes.adminUsers(info);
        if (loadedAhead) {
          // The load ahead does not always complete on a first visit: open the page until it did.
          await expect(async () => {
            await Promise.all([
              page.waitForEvent('requestfinished', {
                predicate: request =>
                  new URL(request.url()).pathname === users && request.headers().rsc === '1',
                timeout: 10_000,
              }),
              gotoApp(page, routes.adminBranches(info), info, { marker: 'branches-screen' }),
            ]);
          }).toPass({ timeout: 45_000 });
          await visible(page.locator(`a[href="${users}"]`))
            .first()
            .click();
          await expect(visible(page.getByTestId('admin-users-page'))).toHaveCount(1);
        } else {
          const search = `${users}?search=${encodeURIComponent(email)}`;
          await gotoApp(page, search, info, { marker: 'admin-users-page' });
        }
        const start = page.url();
        const badge = visible(page.locator(`a[href*="/admin/claims/${claimId}"]`));
        const receipt = page.waitForResponse(answer =>
          Boolean(answer.request().postData()?.includes(messageId))
        );
        await badge.click();
        await expect(page).toHaveURL(url => url.pathname.endsWith(`/admin/claims/${claimId}`));
        expect((await receipt).ok()).toBe(true);
        await expect.poll(() => isRead(messageId)).toBe(true);
        await page.goBack();
        await expect(page).toHaveURL(start);
        await expect(visible(page.getByText(memberId, { exact: true })).first()).toBeVisible();
        await expect(badge).toHaveCount(0);
      });
    });
  }
});
