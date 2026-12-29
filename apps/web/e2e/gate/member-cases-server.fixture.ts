import { and, claims, db, eq, inArray, notifications } from '@interdomestik/database';
import { claimLifecycleFieldsForStatus } from '@interdomestik/database/claim-lifecycle';
import { randomUUID } from 'node:crypto';
import type { Locator, Page, TestInfo } from '@playwright/test';

import { expect } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import type { UploadCase } from './member-upload-steps.fixture';

export const visible = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

export async function expectCaseAddressNavigation(page: Page, info: TestInfo, rowTitle: string) {
  const path = routes.memberClaims(info);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoApp(page, `${path}#section`, info, { marker: 'member-claims-table-region' });
  const dock = visible(page, 'role-shell-bottom-nav');
  await dock.locator(`a[href="${path}"]`).click();
  await expect(
    visible(page, 'member-claims-table-region').getByText(rowTitle, { exact: true })
  ).toBeVisible();

  // A nonempty search address exposes the search field even with a small fixture population.
  await gotoApp(page, `${path}?status=your-turn&search=G`, info, {
    marker: 'member-claims-table-region',
  });
  const input = visible(page, 'member-claims-search-input');
  const list = visible(page, 'member-claims-table-region');
  const row = list.getByText(rowTitle, { exact: true });
  await input.fill('Glass');
  await input.press('Enter');
  await expect(page).toHaveURL(url => url.searchParams.get('search') === 'Glass');
  await expect(input).toHaveValue('Glass');
  await expect(row).toBeVisible();

  const all = visible(page, 'member-case-filter-all');
  const turn = visible(page, 'member-case-filter-your-turn');
  const matchesAll = (url: URL) =>
    url.pathname === path &&
    url.searchParams.get('search') === 'Glass' &&
    !url.searchParams.has('status');
  let release = () => {};
  const delayedAnswer = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route(
    matchesAll,
    async route => {
      await delayedAnswer;
      await route.continue();
    },
    { times: 1 }
  );
  try {
    await all.click();
    await expect(turn).toHaveAttribute('aria-current', 'page');
    await expect(input).toHaveValue('Glass');
    await expect(row).toBeVisible();
  } finally {
    release();
  }
  await expect(page).toHaveURL(matchesAll);
  await expect(all).toHaveAttribute('aria-current', 'page');
  await expect(input).toHaveValue('Glass');
  await expect(row).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(
    url =>
      url.searchParams.get('status') === 'your-turn' && url.searchParams.get('search') === 'Glass'
  );
  await expect(turn).toHaveAttribute('aria-current', 'page');
  await expect(input).toHaveValue('Glass');
  await expect(row).toBeVisible();
}

export async function openMarkedHomeRequest(
  page: Page,
  action: Locator,
  claimPath: string,
  requestId: string,
  info: TestInfo,
  baseURL: string
) {
  const href = `${claimPath}/upload?request=${requestId}&step=next`;
  await expect(action).toHaveAttribute('href', href);
  await action.click();
  await expect(page).toHaveURL(url => url.pathname + url.search === href);
  await expect(visible(page, 'member-upload-page-ready')).toBeVisible();
  const fragment = `#information-request-${requestId}`;
  await gotoApp(page, `${claimPath}${fragment}`, info, {
    baseURL,
    marker: 'member-claim-detail-page',
  });
  await expect(page).toHaveURL(url => url.pathname === claimPath && url.hash === fragment);
}

export async function expectKeyboardPaging(page: Page, info: TestInfo, memberCase: UploadCase) {
  const group = `Glass fixtures ${memberCase.claimNumber}`;
  const rows = Array.from({ length: 11 }, (_, index) => ({
    id: randomUUID(),
    tenantId: memberCase.tenantId,
    accessTenantId: memberCase.tenantId,
    userId: memberCase.memberId,
    title: `${group} ${index + 1}`,
    category: 'vehicle',
    companyName: 'Fixture insurer',
    ...claimLifecycleFieldsForStatus('evaluation'),
  }));
  const ids = rows.map(row => row.id);
  await db.insert(claims).values(rows);
  try {
    const path = routes.memberClaims(info);
    await gotoApp(page, `${path}?status=office&search=${encodeURIComponent(group)}`, info, {
      marker: 'member-claims-table-region',
    });
    const list = visible(page, 'member-claims-table-region');
    const next = list.getByTestId('member-claims-page-next');
    await expect(list.getByTestId('member-case-row')).toHaveCount(10);
    await next.focus();
    await next.press('Enter');
    await expect(page).toHaveURL(
      url =>
        url.searchParams.get('page') === '2' &&
        url.searchParams.get('status') === 'office' &&
        url.searchParams.get('search') === group
    );
    await expect(list.getByTestId('member-case-row')).toHaveCount(1);
    await expect(list.locator(':scope:focus, a:focus')).toHaveCount(1);
  } finally {
    await db
      .delete(claims)
      .where(and(eq(claims.tenantId, memberCase.tenantId), inArray(claims.id, ids)));
  }
}

export async function expectUnreadNoticeOpensCases(
  page: Page,
  info: TestInfo,
  memberCase: UploadCase
) {
  const id = randomUUID();
  const ownerAndId = and(
    eq(notifications.tenantId, memberCase.tenantId),
    eq(notifications.userId, memberCase.memberId),
    eq(notifications.id, id)
  );
  const title = `Case update ${memberCase.claimNumber}`;
  const path = routes.memberClaims(info);
  await db.insert(notifications).values({
    id,
    tenantId: memberCase.tenantId,
    userId: memberCase.memberId,
    title,
    content: 'Case list browser fixture.',
    type: 'claim_status_changed',
    actionUrl: path,
    isRead: false,
  });
  try {
    await gotoApp(page, routes.member(info), info, { marker: 'member-dashboard-ready' });
    await visible(page, 'notification-center-trigger').click();
    // Claim notices localize the stored title. The list href distinguishes this row from case links.
    const destination = page
      .locator(`a[href="${path}"]`)
      .and(page.getByTestId('notification-action'));
    const notice = visible(page, 'notification-item-claim_status_changed').filter({
      has: destination,
    });
    await expect(notice.locator('button')).toBeVisible();
    await notice.getByTestId('notification-action').click();
    await expect(page).toHaveURL(url => url.pathname === path && !url.search && !url.hash);
    await expect(visible(page, 'member-claims-table-region').getByRole('table')).toBeVisible();
    const stored = await db.query.notifications.findFirst({
      columns: { isRead: true },
      where: ownerAndId,
    });
    expect(stored?.isRead).toBe(true);
  } finally {
    await db.delete(notifications).where(ownerAndId);
  }
}
