import { visibleMemberCaseWords } from './member-case-section.fixture';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from '../fixtures/auth.fixture';
import { getTenantFromTestInfo } from '../fixtures/auth.project';
import { routes } from '../routes';
import { initializeConsent } from '../utils/consent';
import { gotoApp } from '../utils/navigation';

const SURFACES = [
  { path: 'claims', marker: 'member-claims-filter-region' },
  { path: 'documents', marker: 'member-documents-page-ready' },
  { path: 'help', marker: 'member-page-ready' },
  { path: 'membership', marker: 'membership-page-ready' },
  { path: 'membership/card', marker: 'member-membership-card-ready' },
  { path: 'membership/success', marker: 'success-page-ready' },
  { path: 'policies', marker: 'dashboard-page-ready', ready: 'a[href$="/policies/upload"]' },
  { path: 'policies/upload', marker: 'dashboard-page-ready', ready: 'input#policy' },
  { path: 'settings', marker: 'dashboard-page-ready', ready: '#profile input' },
  { path: 'rights', marker: 'dashboard-page-ready', ready: 'a[href$="/claims/new"]' },
  { path: 'diaspora', marker: 'diaspora-form-ready' },
  { path: 'claim-report', marker: 'report-page-ready' },
  { path: 'green-card', marker: 'green-card-page-ready' },
  { path: 'benefits', marker: 'benefits-page-ready' },
  { path: 'incident-guide', marker: 'incident-guide-page-ready' },
  { path: 'claims/new', marker: 'new-claim-page-ready' },
] as const;

function localesFor(info: TestInfo): readonly string[] {
  return routes.getLocale(info) === 'mk' ? ['mk'] : ['sq', 'de'];
}

function memberContent(page: Page): Locator {
  return page.getByTestId('role-shell').locator('main > div.overflow-x-hidden');
}

/** The scroller itself must fit; its intentionally wider descendants may scroll locally. */
function overflowingElements(root: Element): string[] {
  const viewportWidth = document.documentElement.clientWidth;
  const failures: string[] = [];
  for (const element of [root, ...root.querySelectorAll('*')]) {
    if (!element.getClientRects().length || getComputedStyle(element).visibility === 'hidden') {
      continue;
    }
    let ancestor = element.parentElement;
    let locallyScrolled = false;
    while (ancestor && ancestor !== root && root.contains(ancestor)) {
      const overflowX = getComputedStyle(ancestor).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll') {
        locallyScrolled = true;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    if (locallyScrolled) continue;
    const right = element.getBoundingClientRect().right;
    if (right > viewportWidth + 0.5) {
      const identity = element.getAttribute('data-testid') ?? element.tagName;
      const text = element.textContent?.trim().slice(0, 90) ?? '';
      failures.push(`${identity} right=${right.toFixed(2)}: ${text}`);
    }
  }
  return failures;
}

async function expectReachableAction(page: Page, action: Locator): Promise<void> {
  // The resized viewport can report its new width before the shell shows the phone's navigation.
  await expect(page.getByTestId('role-shell-sidebar')).toHaveCount(0);
  await expect(page.getByTestId('role-shell-bottom-nav')).toBeVisible();
  // Seed the tab order without scrolling the document before the keyboard interaction.
  await action.evaluate(element => element.focus({ preventScroll: true }));
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(action).toBeFocused();
  await expect(action).toBeInViewport();
  expect((await action.boundingBox())?.height).toBeGreaterThanOrEqual(56);
  await action.click({ trial: true });
}

/**
 * Chromium can serve style and layout reads from before a root font-size change until the next
 * rendered frame. Wait for a frame whose body text uses the new size, so the overflow and focus
 * checks run on that layout and not on one it replaces right after Tab scrolled.
 */
async function setRootFontSize(page: Page, size: string, bodyFontSize: string): Promise<void> {
  await page.locator('html').evaluate((element, value) => {
    element.style.fontSize = value;
  }, size);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<string>(resolve => {
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(getComputedStyle(document.body).fontSize))
            );
          })
      )
    )
    .toBe(bodyFontSize);
}

/** The width of a frame drawn after the resize, so that Tab does not scroll in the previous layout. */
function renderedWidth(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.innerWidth)));
      })
  );
}

async function expectReflow(page: Page, label: string, action?: Locator): Promise<void> {
  const content = memberContent(page);
  await expect(content).toHaveCount(1);
  await expect(content.getByRole('heading').first()).toBeVisible();
  // Removing both axes avoids CSS computing visible back to auto beside a hidden other axis.
  await content.evaluate(element => {
    element.style.overflowX = 'visible';
    element.style.overflowY = 'visible';
  });
  await expect(content).toHaveCSS('overflow-x', 'visible');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const ported = /\/member(?:\/claims(?:\/[^/]+)?|\/membership)?$/u.test(label);
  for (const width of ported ? [320, 360, 375, 390, 430] : [320, 430]) {
    await page.setViewportSize({ width, height: 800 });
    // The member has no sidebar to wait for: the dock shows that the phone's layout is in place.
    await expect(page.getByTestId('role-shell-bottom-nav')).toBeVisible();
    await expect.poll(() => renderedWidth(page)).toBe(width);
    await expect
      .poll(() => content.evaluate(overflowingElements), { message: `${label} at ${width}px` })
      .toEqual([]);
    if (action) await expectReachableAction(page, action);
    if (!ported || width !== 320) continue;
    const [previous, bodyFontSize] = await page.evaluate(() => [
      document.documentElement.style.fontSize,
      getComputedStyle(document.body).fontSize,
    ]);
    const enlarged = `${Number.parseFloat(bodyFontSize) * 2}px`;
    await setRootFontSize(page, '200%', enlarged);
    try {
      await expect
        .poll(() => content.evaluate(overflowingElements), { message: `${label} at 320px/200%` })
        .toEqual([]);
      if (action) await expectReachableAction(page, action);
    } finally {
      await setRootFontSize(page, previous, bodyFontSize);
    }
  }
}

async function expectClaimsSettled(page: Page): Promise<void> {
  await expect(
    page.getByTestId('member-claims-table-region').or(page.getByTestId('member-claims-empty'))
  ).toBeVisible();
}

test.describe('Member pages reflow inside the role shell', () => {
  test('the member home keeps three regions and reachable actions with enlarged text', async ({
    authenticatedPage: page,
  }, info) => {
    await initializeConsent(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const path = routes.member(info);
    await gotoApp(page, path, info, { marker: 'member-dashboard-ready' });
    const home = memberContent(page).getByTestId('member-dashboard-ready');
    await expect(home.locator('section[aria-label]')).toHaveCount(2);
    const action = home.getByTestId('member-start').getByRole('link');
    await expect(action).toBeVisible();
    await expectReflow(page, path, action);
  });

  for (const surface of SURFACES) {
    test(`${surface.path} fits narrow mobile viewports`, async ({
      authenticatedPage: page,
    }, info) => {
      test.setTimeout(120_000);
      await initializeConsent(page);
      await page.setViewportSize({ width: 320, height: 800 });
      for (const locale of localesFor(info)) {
        const path = `${routes.member(locale)}/${surface.path}`;
        const response = await gotoApp(page, path, info, { marker: surface.marker });
        expect(response?.status(), path).toBe(200);
        await expect(page).toHaveURL(url => url.pathname === path);
        if ('ready' in surface) {
          await expect(memberContent(page).locator(surface.ready).first()).toBeVisible();
        }
        if (surface.path === 'claims') await expectClaimsSettled(page);
        await expectReflow(page, path);
      }
    });
  }

  test('the phone case row keeps four facts and the full table starts at 900px', async ({
    authenticatedPage: page,
  }, info) => {
    await initializeConsent(page);
    await page.setViewportSize({ width: 900, height: 800 });
    const path = routes.memberClaims(info);
    await gotoApp(page, path, info, { marker: 'member-claims-filter-region' });

    // Scope to the mounted shell: streamed SSR chunks can briefly hold a hidden copy outside it.
    const content = memberContent(page);
    const table = content.getByTestId('member-claims-table-region').getByRole('table');
    const row = table
      .getByRole('row')
      .filter({ has: page.getByRole('link') })
      .first();
    await expect(row).toHaveCSS('display', 'table-row');
    const cells = row.getByRole('cell');
    await expect(cells).toHaveCount(6);
    const link = row.getByRole('link');
    await expect(link).toHaveCount(1);
    const title = await link.innerText();
    const href = await link.getAttribute('href');
    const facts = await Promise.all(
      [1, 2, 3, 4, 5].map(index => cells.nth(index).locator('div').first().innerText())
    );
    if (!href) throw new Error('Expected the seeded case link to open its record');

    for (const [index, fact] of facts.entries()) {
      const value = cells
        .nth(index + 1)
        .locator('div')
        .first();
      await expect(value).toBeVisible();
      await expect(value).toHaveText(fact, { useInnerText: true });
    }

    await page.setViewportSize({ width: 899, height: 800 });
    await expect(row).toHaveCSS('display', 'grid');
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(row).toHaveCSS('display', 'grid');
    await expect(cells).toHaveCount(2);
    await expect(cells.nth(1).getByTestId('case-phase-small')).toBeVisible();
    const visibleWords = (await row.innerText()).trim().split(/\s+/u);
    expect(visibleWords).not.toContain('-');
    const phoneWords = await visibleMemberCaseWords(row);
    expect(phoneWords).toBeLessThanOrEqual(12);
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAccessibleName(title);
    await expect(link).toHaveAttribute('href', href);

    // The title link's hit area extends through the phase on phones.
    const phase = cells.nth(1);
    await phase.evaluate(cell => cell.scrollIntoView({ block: 'center' }));
    const box = await phase.boundingBox();
    if (!box) throw new Error('Expected the phase to have a hit area');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page).toHaveURL(url => url.pathname === href);
  });

  test('a member claim detail fits narrow mobile viewports', async ({
    authenticatedPage: page,
  }, info) => {
    test.setTimeout(120_000);
    await initializeConsent(page);
    await page.setViewportSize({ width: 320, height: 800 });
    for (const locale of localesFor(info)) {
      const claimsPath = routes.memberClaims(locale);
      await gotoApp(page, claimsPath, info, { marker: 'member-claims-filter-region' });
      await expectClaimsSettled(page);
      const claimLink = page.getByTestId('member-claims-table-region').locator('tbody a').first();
      await expect(claimLink).toBeVisible();
      const href = await claimLink.getAttribute('href');
      expect(href).toMatch(new RegExp(`^${claimsPath}/[^/]+$`));
      if (!href) throw new Error('The seeded member must have a claim detail link');
      const response = await gotoApp(page, href, info, { marker: 'member-claim-detail-page' });
      expect(response?.status()).toBe(200);
      await expect(page).toHaveURL(url => url.pathname === href);
      await expectReflow(page, href);
    }
  });

  test('the neutral membership success recheck fits narrow mobile viewports', async ({
    loginAs,
    page,
  }, info) => {
    // Only KS seeds member_empty, the neutral member that reaches the recheck without writes.
    test.skip(getTenantFromTestInfo(info) !== 'ks', 'KS has the dedicated empty member fixture');
    test.setTimeout(120_000);
    await initializeConsent(page);
    await loginAs('member_empty');
    await page.setViewportSize({ width: 320, height: 800 });
    for (const locale of ['sq', 'de']) {
      const path = `${routes.member(locale)}/membership/success`;
      await gotoApp(page, path, info, { marker: 'success-page-ready' });
      // Scope to the mounted shell: streamed SSR chunks can briefly hold a hidden copy outside it.
      const success = memberContent(page).getByTestId('success-page-ready');
      await expect(success.getByTestId('success-account-neutral')).toBeVisible();
      const recheck = success.locator('a[aria-describedby="membership-status-helper"]');
      await expect(recheck).toHaveCount(1);
      await recheck.click();
      await expect(success.getByRole('status')).toBeVisible();
      await expectReflow(page, `${path} after recheck`);
    }
  });
});
