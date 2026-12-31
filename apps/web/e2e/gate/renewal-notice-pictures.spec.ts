import type { Locator, Page, TestInfo } from '@playwright/test';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import mk from '../../src/messages/mk/admin-failed-deliveries.json';
import sq from '../../src/messages/sq/admin-failed-deliveries.json';
import { expect, test } from '../fixtures/auth.fixture';
import { getProjectUrlInfo, ipForRole } from '../fixtures/auth.project';
import { path as routePath } from '../fixtures/routes';
import { gotoApp } from '../utils/navigation';
import { dismissCookies } from './acq3b-ui.fixture';
import {
  withBranchOverviewScopeFixture,
  type BranchOverviewScopeFixture,
} from './branch-overview-scope.fixture';
import { countryOf } from './member-upload-steps.fixture';
import {
  longName,
  withCompanyPictureRows,
  withHeldPictureRows,
  withoutAccount,
} from './renewal-notice-pictures.fixture';

type State = 'empty' | 'several' | 'error' | 'many';
const rawMessageKey = /\b(?:[a-z][a-z\d_]*\.)+[a-z][a-z\d_]*\b/i;
const output = process.env.VIS_OUT;
// The streamed copy of the page can stay hidden outside the shell; only the shown page counts.
const deliveriesOf = (page: Page) =>
  page.getByTestId('role-shell').getByTestId('failed-deliveries-page');
const panelOf = (page: Page) => deliveriesOf(page).getByTestId('renewal-notice-panel');

async function login(
  page: Page,
  info: TestInfo,
  origin: string,
  fixture: BranchOverviewScopeFixture
) {
  await page.context().clearCookies();
  const response = await page.request.post(`${origin}/api/auth/sign-in/email`, {
    data: { email: fixture.tenantAdmin.email, password: fixture.password },
    headers: {
      Origin: origin,
      'x-forwarded-for': ipForRole('admin'),
      ...info.project.use.extraHTTPHeaders,
    },
  });
  expect(response.ok()).toBe(true);
}

async function assertEndAction(page: Page) {
  const last = deliveriesOf(page).locator('a:visible, button:visible').last();
  const reachable = await last.evaluate(node => {
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (['auto', 'scroll'].includes(getComputedStyle(parent).overflowY))
        parent.scrollTop = parent.scrollHeight;
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    const box = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  });
  expect(reachable, 'The last delivery control is above the bottom navigation').toBe(true);
}

async function resetScroll(page: Page) {
  await deliveriesOf(page).evaluate(node => {
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)) parent.scrollTop = 0;
    }
    window.scrollTo(0, 0);
  });
}

async function readLayout(panel: Locator) {
  return await panel.evaluate(node => {
    const words = (element: HTMLElement) =>
      element.innerText.trim().split(/\s+/u).filter(Boolean).length;
    const rows = Array.from(node.querySelectorAll<HTMLElement>('summary'));
    const sizes = rows.map(row => row.getBoundingClientRect().height);
    const rowWords = rows.map(words);
    const box = node.getBoundingClientRect();
    return {
      words: words(node as HTMLElement),
      rows: rows.length,
      maxRowWords: rowWords.length ? Math.max(...rowWords) : 0,
      minRowHeight: sizes.length ? Math.min(...sizes) : null,
      horizontalOverflow: Math.max(
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
        node.scrollWidth - node.clientWidth,
        -box.left,
        box.right - document.documentElement.clientWidth
      ),
    };
  });
}

async function openFirstOfEachKind(panel: Locator) {
  for (const kind of ['held', 'failed']) {
    const first = panel
      .getByTestId('renewal-notice-row')
      .filter({
        has: panel.page().locator(`summary [data-kind="${kind}"]`),
      })
      .first();
    await first.locator('summary').click();
    await expect(first.locator('details')).toHaveJSProperty('open', true);
  }
}

async function assertPhoneTextFits(page: Page, panel: Locator) {
  await page.setViewportSize({ width: 320, height: 844 });
  const originalSize = await page.evaluate(() => {
    const root = document.documentElement;
    const original = root.style.fontSize;
    root.style.fontSize = '200%';
    return original;
  });
  try {
    expect((await readLayout(panel)).horizontalOverflow).toBeLessThanOrEqual(1);
  } finally {
    await page.evaluate(size => {
      document.documentElement.style.fontSize = size;
    }, originalSize);
    await page.setViewportSize({ width: 390, height: 844 });
  }
}

async function assertPictureState(
  page: Page,
  state: State,
  copy: typeof sq.admin.failedDeliveries
) {
  const panel = panelOf(page);
  await expect(panel.getByRole('heading')).toHaveText(copy.renewalNotices.title);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(panel.getByTestId('renewal-notice-row')).toHaveCount(
    { empty: 0, error: 0, several: 4, many: 50 }[state]
  );
  if (state === 'empty') await expect(panel.getByText(copy.renewalNotices.empty)).toBeVisible();
  if (state === 'error')
    await expect(panel.getByRole('button', { name: copy.retry })).toBeVisible();
  if (state === 'many') await expect(panel.getByText(copy.renewalNotices.overflow)).toBeVisible();
  if (state === 'several') {
    // The profile link repeats the name for screen readers.
    await expect(panel.locator('summary').getByText(longName)).toBeVisible();
    const row = panel.getByTestId('renewal-notice-row').filter({ hasText: withoutAccount });
    await expect(row.getByText(copy.renewalNotices.noAccount)).toBeVisible();
    await expect(row.locator('a')).toHaveCount(0);
  }
}

async function photograph(
  page: Page,
  info: TestInfo,
  state: State,
  directory: string,
  diagnostics: string[]
) {
  const locale = countryOf(info) === 'ks' ? 'sq' : 'mk';
  const catalogue = locale === 'sq' ? sq : mk;
  const { failedDeliveries: copy } = catalogue.admin;
  const loadPicturePage = async () => {
    await gotoApp(page, routePath(info, `/${locale}/admin/failed-deliveries`), info, {
      marker: 'failed-deliveries-page',
    });
    await dismissCookies(page);
    await assertPictureState(page, state, copy);
  };
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await loadPicturePage();
    const panel = panelOf(page);
    if (width === 390) {
      await assertPhoneTextFits(page, panel);
      await loadPicturePage();
    }
    const layout = await readLayout(panel);
    expect(layout.horizontalOverflow).toBeLessThanOrEqual(1);
    expect(layout.maxRowWords).toBeLessThanOrEqual(18);
    if (layout.minRowHeight !== null) expect(layout.minRowHeight).toBeGreaterThanOrEqual(44);
    if (layout.rows > 0) await openFirstOfEachKind(panel);
    await expect(page.locator('body')).not.toContainText(/MISSING_MESSAGE/);
    // innerText keeps neighbouring sentences on lines of their own; textContent would glue them.
    expect(await deliveriesOf(page).innerText()).not.toMatch(rawMessageKey);
    expect(diagnostics).toEqual([]);
    await assertEndAction(page);
    await resetScroll(page);
    // The fixed phone bar belongs at the foot of the picture, not across the rows.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width, height });
    const { documentWidth, windowWidth } = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      windowWidth: window.innerWidth,
    }));
    expect(documentWidth).toBeLessThanOrEqual(Math.min(width, windowWidth));
    const key = `${state}-${locale}-${width}`;
    await page.screenshot({
      path: join(directory, `${key}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await appendFile(
      join(directory, 'measure.txt'),
      `${key} ${JSON.stringify(layout)} endActionVisible=true\n`
    );
  }
}

test('renewal notice pictures on the administrator delivery page', async ({ page }, info) => {
  info.skip(
    !output || !['gate-ks-sq', 'gate-mk-mk'].includes(info.project.name),
    'Pictures lane requires VIS_OUT and the KS or MK gate project'
  );
  if (!output) throw new Error('VIS_OUT is required');
  test.setTimeout(180_000);
  const { origin } = getProjectUrlInfo(info, null);
  const diagnostics: string[] = [];
  page.on('console', message => {
    if (
      /MISSING_MESSAGE/.test(message.text()) ||
      (/^[\w.]+$/.test(message.text()) && rawMessageKey.test(message.text()))
    )
      diagnostics.push(message.text());
  });
  page.on('pageerror', error => {
    if (/MISSING_MESSAGE/.test(error.message)) diagnostics.push(error.message);
  });
  await mkdir(output, { recursive: true });
  const capture = (state: State) => photograph(page, info, state, output, diagnostics);
  await withBranchOverviewScopeFixture(info.project.name, origin, async fixture => {
    await login(page, info, origin, fixture);
    await capture('empty');
    await withCompanyPictureRows(fixture, true, () => capture('error'));
    await panelOf(page).getByRole('button').click();
    await expect(panelOf(page).locator('[data-kind="empty"]')).toBeVisible();
    await withCompanyPictureRows(fixture, false, () =>
      withHeldPictureRows(fixture, async addMany => {
        await capture('several');
        await addMany();
        await capture('many');
      })
    );
  });
});
