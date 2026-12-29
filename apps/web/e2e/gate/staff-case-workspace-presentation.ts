import { openStaffCaseRow } from './staff-case-disclosures';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

export type PresentationMetrics = {
  rootFontSizePx: number;
  viewport: { width: number; height: number };
  devicePixelRatio: number;
  documentOverflowPx: number;
  bodyOverflowPx: number;
  workspaceOverflowPx: number;
  workspaceWidthPx: number;
};

export type WorkspaceTextSizes = { heading: number | null; paragraph: number | null };

export type AnchorGeometry = {
  section: string;
  stickyHeaderCount: number;
  compactHeaderCount: number;
  headerBottomPx: number;
  headerHeightPx: number;
  /** Top of the phone's dock, or the foot of the window where there is none. */
  dockTopPx: number;
  targetTopPx: number;
  headingTopPx: number | null;
  targetGapPx: number;
  headingGapPx: number | null;
};

export function visible(page: Page, testId: string) {
  return page.getByTestId(testId).filter({ visible: true });
}

export function navLink(page: Page, section: string) {
  return page
    .locator(`[data-testid="staff-claim-workspace-nav-link"][data-section="${section}"]`)
    .filter({ visible: true });
}

export async function workspaceRoot(page: Page) {
  const workspace = visible(page, 'staff-claim-detail-ready');
  await expect(workspace).toHaveCount(1);
  return workspace;
}

// Next can leave a stale hidden ready marker, so region order is read inside the single visible
// workspace node instead of through document-wide id lookups.
export async function regionOrder(page: Page, regions: readonly string[]): Promise<string[]> {
  const workspace = await workspaceRoot(page);
  return workspace.evaluate(
    (root, ids) => {
      const found = ids.flatMap(id => {
        const node = root.querySelector(`[id="${id}"]`);
        return node ? [{ id, node }] : [];
      });
      found.sort((a, b) =>
        a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
      );
      return found.map(entry => entry.id);
    },
    [...regions]
  );
}

/** Measures document, body and visible-workspace overflow so reflow failures cannot be masked. */
export async function presentationMetrics(page: Page): Promise<PresentationMetrics> {
  const workspace = await workspaceRoot(page);
  return workspace.evaluate(node => {
    const overflow = (element: Element | null) =>
      element ? Math.round(element.scrollWidth - element.clientWidth) : -1;
    return {
      rootFontSizePx: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
      viewport: { width: window.innerWidth, height: window.innerHeight },
      devicePixelRatio: window.devicePixelRatio,
      documentOverflowPx: overflow(document.documentElement),
      bodyOverflowPx: overflow(document.body),
      workspaceOverflowPx: overflow(node),
      workspaceWidthPx: Math.round(node.getBoundingClientRect().width),
    };
  });
}

/** Reads representative heading and paragraph text sizes inside the visible workspace. */
export async function workspaceTextSizes(page: Page): Promise<WorkspaceTextSizes> {
  const workspace = await workspaceRoot(page);
  return workspace.evaluate(node => {
    const read = (selector: string) => {
      const element = node.querySelector(selector);
      return element ? Number.parseFloat(getComputedStyle(element).fontSize) : null;
    };
    return { heading: read('h1, h2, h3'), paragraph: read('p') };
  });
}

// Activates a local CSS root font scale from the measured baseline and waits for the real
// computed value: no browser zoom and no style or security policy is involved.
export async function activateRootFontScale(
  page: Page,
  baselineRootFontPx: number
): Promise<number> {
  expect(baselineRootFontPx).toBeGreaterThan(0);
  const targetRootFontPx = baselineRootFontPx * 2;
  await page.evaluate(px => {
    document.documentElement.style.setProperty('font-size', `${px}px`, 'important');
  }, targetRootFontPx);
  const readRootFontPx = () =>
    page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).fontSize));
  await expect.poll(readRootFontPx).toBe(targetRootFontPx);
  return targetRootFontPx;
}

export async function recordPresentation(
  page: Page,
  testInfo: TestInfo,
  label: string
): Promise<PresentationMetrics> {
  const metrics = await presentationMetrics(page);
  await testInfo.attach(`staff-case-workspace-${label}-metrics`, {
    body: JSON.stringify(metrics, null, 2),
    contentType: 'application/json',
  });
  await testInfo.attach(`staff-case-workspace-${label}`, {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png',
  });
  return metrics;
}

export function expectNoHorizontalOverflow(metrics: PresentationMetrics) {
  expect(metrics.workspaceWidthPx).toBeGreaterThan(0);
  expect(metrics.workspaceOverflowPx).toBeLessThanOrEqual(1);
  expect(metrics.bodyOverflowPx).toBeLessThanOrEqual(1);
  expect(metrics.documentOverflowPx).toBeLessThanOrEqual(1);
}

/**
 * Measures the scrolled position of a section destination against the real shared header. The
 * header is located by the shipped responsive-compact marker, falling back to the single sticky
 * header actually rendered, then to the phone's, which scrolls away with the page, so the comparison uses measured geometry rather than assumed heights.
 */
export async function anchorGeometry(page: Page, section: string): Promise<AnchorGeometry> {
  const workspace = await workspaceRoot(page);
  return workspace.evaluate((root, id) => {
    const headers = Array.from(document.querySelectorAll('header'));
    const sticky = headers.filter(element => getComputedStyle(element).position === 'sticky');
    const compact = headers.filter(element => element.dataset.density === 'responsive-compact');
    const header =
      compact[0] ?? sticky[0] ?? document.querySelector<HTMLElement>('[data-role-shell-header]');
    const headerRect = header ? header.getBoundingClientRect() : null;
    // A header that scrolled away covers nothing; the window's own edge is then the limit.
    const headerBottomPx = headerRect ? Math.max(0, Math.round(headerRect.bottom)) : -1;
    const dock = document
      .querySelector('[data-role-shell-bottom-navigation]')
      ?.getBoundingClientRect();
    const dockTopPx = dock?.height ? Math.round(dock.top) : window.innerHeight;
    const target = root.querySelector(`[id="${id}"]`);
    const heading = target ? target.querySelector('h1, h2, h3') : null;
    const targetTopPx = target ? Math.round(target.getBoundingClientRect().top) : Number.NaN;
    const headingTopPx = heading ? Math.round(heading.getBoundingClientRect().top) : null;
    return {
      section: id,
      stickyHeaderCount: sticky.length,
      compactHeaderCount: compact.length,
      headerBottomPx,
      dockTopPx,
      headerHeightPx: headerRect ? Math.round(headerRect.height) : -1,
      targetTopPx,
      headingTopPx,
      targetGapPx: targetTopPx - headerBottomPx,
      headingGapPx: headingTopPx === null ? null : headingTopPx - headerBottomPx,
    };
  }, section);
}

/**
 * Keyboard-activates one section destination and proves the landed geometry: the section box and
 * its heading both stay below the sticky header bottom, which URL or visibility checks cannot see.
 */
export async function expectAnchorBelowStickyHeader(
  page: Page,
  testInfo: TestInfo,
  section: string,
  label: string
): Promise<AnchorGeometry> {
  const link = navLink(page, section);
  await expect(link).toHaveCount(1);
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`#${section}$`));
  await expect(page.locator(`[id="${section}"]`).filter({ visible: true })).toHaveCount(1);

  // Waits for the real settled scroll position as a computed condition; no fixed sleep.
  await expect
    .poll(async () => (await anchorGeometry(page, section)).targetGapPx)
    .toBeGreaterThanOrEqual(0);

  const geometry = await anchorGeometry(page, section);
  await testInfo.attach(`staff-case-workspace-${label}-${section}-anchor`, {
    body: JSON.stringify(geometry, null, 2),
    contentType: 'application/json',
  });
  // Design standard 1.0: the computer's bar stays on top, the phone's scrolls away.
  expect(geometry.stickyHeaderCount).toBe((page.viewportSize()?.width ?? 0) >= 900 ? 1 : 0);
  expect(geometry.headerHeightPx).toBeGreaterThan(0);
  expect(geometry.targetGapPx).toBeGreaterThanOrEqual(0);
  expect(geometry.headingTopPx).not.toBeNull();
  expect(geometry.headingGapPx ?? -1).toBeGreaterThanOrEqual(0);
  expect(geometry.headingTopPx ?? Infinity).toBeLessThan(geometry.dockTopPx);
  return geometry;
}

export async function expectReflow(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => ({
        document: document.documentElement.scrollWidth <= window.innerWidth,
        body: document.body.scrollWidth <= window.innerWidth,
      }))
    )
    .toEqual({ document: true, body: true });
}

/** An account entry of the open sheet leads to its page: the sheet is gone, the page has the focus. */
export async function expectAccountEntryOpensPage(page: Page): Promise<void> {
  const nav = page.getByTestId('role-shell-bottom-nav');
  await nav.getByRole('button').click();
  await page.getByRole('dialog').getByTestId('sidebar-user-menu-button').click();
  await page.getByRole('menu').locator('a[href$="/staff/settings"]').click();
  await expect(page).toHaveURL(/\/staff\/settings$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('main')).toBeFocused();
  await nav.locator('a[href$="/staff/claims"]').click();
  await expect(page.getByTestId('staff-claims-queue').first()).toBeVisible();
}

export async function readStaffQueueFacts(row: Locator) {
  const reference = row.getByTestId('staff-claim-reference');
  const memberNumber = row.getByTestId('staff-claim-member-number');
  const updated = row.locator('[data-office-column="updated"]');
  await expect(reference).toBeVisible();
  const caseNumber = (await reference.innerText()).trim();
  const member = (await memberNumber.count())
    ? (await memberNumber.innerText()).replace(/^#/u, '')
    : null;
  const date = (await updated.count()) ? (await updated.innerText()).trim() : null;
  const phase = row.getByTestId('staff-claim-phase');
  await expect(phase).toBeVisible();
  const phaseLabel = await phase.innerText();
  const cellCount = await row.locator('td').count();
  return { caseNumber, member, date, phaseLabel, cellCount };
}

export async function expectStaffQueueDetailFacts(
  page: Page,
  row: Locator,
  facts: Awaited<ReturnType<typeof readStaffQueueFacts>>
) {
  const { caseNumber, member, date, phaseLabel, cellCount } = facts;
  await expect(row.locator('td')).toHaveCount(cellCount);
  await expect(row.getByTestId('staff-claim-phase')).toHaveText(phaseLabel);
  await expect(row.getByTestId('staff-claim-reference')).toBeHidden();
  await expect(row.getByTestId('staff-claim-member-number')).toBeHidden();
  await expect(row.locator('[data-office-column="updated"]')).toBeHidden();
  await row.getByTestId('staff-claims-view').click();
  const detail = page.getByTestId('staff-claim-detail-ready').filter({ visible: true });
  await openStaffCaseRow(detail.getByTestId('staff-claim-detail-member'));
  await expect(detail.getByTestId('staff-claim-workspace-reference')).toHaveText(caseNumber);
  if (member) await expect(detail.getByTestId('staff-claim-detail-member')).toContainText(member);
  if (date) await expect(detail.getByTestId('staff-claim-detail-claim')).toContainText(date);
}

export async function expectLastStaffActionAboveDock(page: Page, queue: Locator) {
  const lastAction = queue.getByTestId('staff-claims-view').last();
  const dock = page.getByTestId('role-shell-bottom-nav');
  await expect
    .poll(async () => {
      // The list may still grow after a resize: look at its end as it is now.
      await lastAction.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const action = await lastAction.boundingBox();
      const bar = await dock.boundingBox();
      return action && bar && action.y >= 0 && action.y + action.height <= bar.y;
    })
    .toBe(true);
}
