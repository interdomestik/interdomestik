import { openMemberCaseSection } from './member-case-section.fixture';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { waitForTestSignal } from './signal-wait.fixture';

// Browser probe: wait for the mobile layout before the native fragment jump measures it.
async function isLayoutSettledAt320Px(link: Element, targetId: string): Promise<boolean> {
  const root = document.documentElement;
  const target = link
    .closest('[data-testid="member-claim-detail-page"]')
    ?.querySelector(`#${targetId}`);
  if (root.clientWidth !== 320 || !target) return false;

  const captureLayout = () =>
    JSON.stringify([
      root.clientWidth,
      root.scrollHeight,
      link.getBoundingClientRect(),
      target.getBoundingClientRect(),
    ]);
  const nextFrameLayout = () =>
    new Promise<string>(resolve => {
      requestAnimationFrame(() => resolve(captureLayout()));
    });

  const layout = captureLayout();
  const nextLayout = await nextFrameLayout();
  const finalLayout = await nextFrameLayout();
  return layout === nextLayout && nextLayout === finalLayout;
}

// Browser probe: the target is on screen and its top stays put across two animation frames.
async function isSettledInViewport(target: Element): Promise<boolean> {
  const { top, bottom } = target.getBoundingClientRect();
  if (top >= window.innerHeight || bottom <= 0) return false;

  const nextFrameTop = () =>
    new Promise<number>(resolve => {
      requestAnimationFrame(() => resolve(target.getBoundingClientRect().top));
    });
  const nextTop = await nextFrameTop();
  const finalTop = await nextFrameTop();
  return top === nextTop && nextTop === finalTop;
}

// The approved case page places History directly after the phase marks.
const READING_ORDER_SELECTORS = [
  '#member-claim-detail-history',
  '#member-claim-detail-progress',
  '[data-testid="member-claim-help-summary"]',
  '#member-claim-detail-messaging',
  '#member-claim-detail-evidence',
];

test('returning member hero opens the member portal through native mobile document navigation', async ({
  page,
  loginAs,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'gate-ks-sq', 'SQ returning-member gate');
  await loginAs('member');
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoApp(page, routes.home(testInfo), testInfo, { marker: 'public-entry-hero' });

  const memberPath = routes.member(testInfo);
  const primary = page
    .getByTestId('public-entry-hero')
    .getByRole('link', { name: 'Hapni hapësirën time' });
  await expect(primary).toBeVisible();
  await expect(primary).toHaveAttribute('href', memberPath);
  await expect(primary).not.toHaveAttribute('target');
  await expect(primary).not.toHaveAttribute('download');

  const [request, response] = await Promise.all([
    page.waitForRequest(candidate => {
      return (
        candidate.isNavigationRequest() &&
        candidate.frame() === page.mainFrame() &&
        candidate.resourceType() === 'document' &&
        new URL(candidate.url()).pathname === memberPath
      );
    }),
    page.waitForResponse(candidate => {
      const candidateRequest = candidate.request();
      return (
        candidateRequest.isNavigationRequest() &&
        candidateRequest.frame() === page.mainFrame() &&
        candidateRequest.resourceType() === 'document' &&
        new URL(candidate.url()).pathname === memberPath
      );
    }),
    primary.click(),
  ]);

  expect(request.resourceType()).toBe('document');
  expect(response.status()).toBe(200);
  await expect(page).toHaveURL(new RegExp(`${memberPath}$`));
  await expect(page.getByTestId('member-dashboard-ready')).toBeVisible();
});

test('member owned cases remain accessible across dashboard, list and mobile account menu', async ({
  page,
  loginAs,
}, testInfo) => {
  await loginAs('member');
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoApp(page, routes.member(testInfo), testInfo, { marker: 'member-dashboard-ready' });
  const links = page
    .getByTestId('member-dashboard-ready')
    .locator('a[href*="/member/claims/"]:not([href$="/new"], [href*="/upload?"])');
  await expect(links.first()).toBeVisible();
  const detailHref = await links.first().getAttribute('href');
  expect(detailHref).toBeTruthy();
  await links.first().click();
  await openMemberCaseSection(page, '[data-testid="member-claim-progress-summary"]');
  await expect(page.locator('[data-testid="member-claim-progress-summary"]:visible')).toHaveCount(
    1
  );
  await page.reload();
  await openMemberCaseSection(page, '#member-claim-detail-progress');
  await expect(page.locator('[data-testid="member-claim-progress-summary"]:visible')).toHaveCount(
    1
  );
  await gotoApp(page, routes.memberClaims(testInfo), testInfo, {
    marker: 'member-claims-table-region',
  });
  // The server streams the list in a hidden holder that goes once the page has its own.
  const list = page.getByTestId('member-claims-table-region');
  await expect(list).toHaveCount(1);
  await expect(list).toBeVisible();
  await expect(page.locator(`a[href="${detailHref}"]`).first()).toBeVisible();
  // The phone's account menu is in the More sheet of the dock.
  await page.getByTestId('role-shell-bottom-nav').getByRole('button').click();
  const account = page.getByRole('dialog').getByTestId('sidebar-user-menu-button');
  await expect(account).toBeVisible();
  await account.click();
  await expect(page.getByRole('menu')).toBeVisible();
  // Logout is the final action in the existing shared account menu.
  await page.getByRole('menuitem').last().click();
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await gotoApp(page, routes.member(testInfo), testInfo, { marker: 'auth-ready' });
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
});

test('member case workspace keeps reading order and keyboard destinations at 320 CSS px and enlarged presentation', async ({
  page,
  loginAs,
}, testInfo) => {
  // Keep the original 60 s available before the signal helper's 30 s cleanup reserve.
  test.setTimeout(90_000);
  await loginAs('member');
  await gotoApp(page, routes.member(testInfo), testInfo, { marker: 'member-dashboard-ready' });
  const caseLinks = page
    .getByTestId('member-dashboard-ready')
    .locator('a[href*="/member/claims/"]:not([href$="/new"], [href*="/upload?"])');
  await expect(caseLinks.first()).toBeVisible();
  // One owned case is enough here; every detail assertion below stays unique and visible.
  await caseLinks.first().click();

  const detail = page.locator('[data-testid="member-claim-detail-page"]:visible');
  await expect(detail).toHaveCount(1);
  const progress = detail
    .locator('details')
    .filter({ has: page.locator('#member-claim-detail-progress') });
  await expect(progress).not.toHaveAttribute('open');
  await progress.locator('summary').press('Enter');
  await expect(progress).toHaveAttribute('open', '');
  for (const id of ['messaging', 'evidence', 'history']) {
    await openMemberCaseSection(page, `#member-claim-detail-${id}`);
  }
  await openMemberCaseSection(page, '[data-testid="member-claim-help-summary"]');
  await expect(page.locator('[data-testid="member-claim-progress-summary"]:visible')).toHaveCount(
    1
  );
  await expect(page.locator('[data-testid="member-claim-help-summary"]:visible')).toHaveCount(1);
  const detailOverflow = () => detail.evaluate(node => node.scrollWidth - node.clientWidth);

  const documentOrder = await detail.evaluate((root, selectors) => {
    const found = selectors
      .map(selector => [selector, root.querySelector(selector)] as const)
      .filter((entry): entry is readonly [string, Element] => entry[1] !== null);
    return found
      .slice()
      .sort((a, b) =>
        a[1].compareDocumentPosition(b[1]) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
      )
      .map(entry => entry[0]);
  }, READING_ORDER_SELECTORS);
  expect(documentOrder).toEqual(READING_ORDER_SELECTORS);

  // 320 CSS px: no horizontal reflow inside the case workspace, all sections still reachable.
  await page.setViewportSize({ width: 320, height: 720 });
  for (const selector of READING_ORDER_SELECTORS) {
    await expect(detail.locator(selector)).toBeVisible();
  }
  expect(await detailOverflow()).toBeLessThanOrEqual(1);

  const messagesLink = detail.locator('a[href="#member-claim-detail-messaging"]');
  const messagesTarget = detail.locator('#member-claim-detail-messaging');
  await expect(messagesLink).toHaveCount(1);
  await waitForTestSignal(
    testInfo,
    'Settle the 320 px layout before the keyboard jump',
    async remaining => {
      await expect
        .poll(
          () => messagesLink.evaluate(isLayoutSettledAt320Px, 'member-claim-detail-messaging'),
          { timeout: remaining() }
        )
        .toBe(true);
    }
  );
  const messages = detail
    .locator('details')
    .filter({ has: page.locator('#member-claim-detail-messaging') });
  await messages.locator('summary').click();
  await expect(messages).not.toHaveAttribute('open');
  await messagesLink.focus();
  await page.keyboard.press('Enter');
  await waitForTestSignal(testInfo, 'Finish the keyboard jump to messages', async remaining => {
    await expect(page).toHaveURL(/#member-claim-detail-messaging$/, { timeout: remaining() });
    await expect
      .poll(() => messagesTarget.evaluate(isSettledInViewport), {
        timeout: remaining(),
      })
      .toBe(true);
    await expect(messagesTarget).toBeInViewport({
      timeout: remaining(),
    });
  });

  await expect(messages).toHaveAttribute('open', '');
  await expect(messagesTarget).toBeFocused();
  await page.reload();
  await expect(messages).toHaveAttribute('open', '');

  // 200% presentation emulated by halving the CSS viewport and doubling the root font size.
  await page.setViewportSize({ width: 640, height: 512 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await openMemberCaseSection(page, '#member-claim-detail-progress');
  await openMemberCaseSection(page, '[data-testid="member-claim-help-summary"]');
  await expect(detail.locator('#member-claim-detail-progress')).toBeVisible();
  await expect(detail.getByTestId('member-claim-help-summary')).toBeVisible();
  await expect(messagesTarget).toBeVisible();
  expect(await detailOverflow()).toBeLessThanOrEqual(1);

  const supportLink = page.locator('[data-testid="member-claim-trust-sla-support-link"]:visible');
  await expect(supportLink).toHaveCount(1);
  const supportHref = await supportLink.getAttribute('href');
  expect(supportHref).toContain('/member/help');
  expect(supportHref).toContain('claimId=');
  expect(supportHref).toContain('source=member_claim_detail');
  await supportLink.focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(url => url.pathname.includes('/member/help'));
  expect(page.url()).toContain('source=member_claim_detail');
  expect(page.url()).toContain('claimId=');
});
