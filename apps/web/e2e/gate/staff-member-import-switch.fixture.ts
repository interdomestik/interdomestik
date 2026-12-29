import type { Page } from '@playwright/test';
import { ACCOUNT_TAB_MARKER } from '../../src/lib/account-tab-browser';
import { expect } from './wp18-member-import.fixture';

const previousImport = [
  '[data-testid="staff-import-chosen-file"]',
  '[data-testid="staff-import-eligible"]',
  '[data-testid="staff-import-history-row"]',
].join(', ');
const fileInput = 'input[type="file"]';
const emptyHistoryId = 'staff-import-history-empty';

export function accountMarker(page: Page) {
  return page.evaluate(key => localStorage.getItem(key), ACCOUNT_TAB_MARKER);
}

export async function exchangeAccountCookies(page: Page, peer: Page) {
  const cookies = await peer.context().cookies();
  await page.context().clearCookies();
  await page.context().addCookies(cookies);
}

function watchImportFrames({
  fileName,
  selectors,
  fileInput,
  awaitCutover = false,
  emptyHistoryId,
}: {
  fileName: string;
  selectors: string;
  fileInput: string;
  awaitCutover?: boolean;
  emptyHistoryId: string;
}) {
  const browser = window as unknown as Window & {
    reportImportFlash: (detail: string) => Promise<void>;
  };

  function inspectFrame() {
    // The old document stays ready until its guard confirms the switch.
    if (
      awaitCutover &&
      !document.documentElement.hasAttribute('data-account-tab-leaving') &&
      !document.querySelector(`[data-testid="${emptyHistoryId}"]`)
    ) {
      requestAnimationFrame(inspectFrame);
      return;
    }
    awaitCutover = false;
    const oldContent = Array.from(document.querySelectorAll<HTMLElement>(selectors)).find(node =>
      node.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    );
    const filledInput = Array.from(document.querySelectorAll<HTMLInputElement>(fileInput)).some(
      input => input.checkVisibility({ visibilityProperty: true }) && input.files?.length
    );
    if (oldContent) void browser.reportImportFlash(oldContent.dataset.testid ?? 'previous import');
    else if (filledInput) void browser.reportImportFlash('native file selection');
    else if (document.body?.innerText.includes(fileName)) void browser.reportImportFlash(fileName);
    else requestAnimationFrame(inspectFrame);
  }

  requestAnimationFrame(inspectFrame);
}

async function expectNoPreviousImportContent(page: Page, fileName: string) {
  await Promise.all([
    expect(page.locator(previousImport)).toHaveCount(0),
    expect(page.locator('body')).not.toContainText(fileName, { useInnerText: true }),
  ]);
}

export async function expectNoPreviousImport(page: Page, fileName: string) {
  await expectNoPreviousImportContent(page, fileName);
  const selectedFileCount = await page
    .locator(fileInput)
    .evaluateAll(inputs =>
      inputs.reduce((count, input) => count + ((input as HTMLInputElement).files?.length ?? 0), 0)
    );
  expect(selectedFileCount).toBe(0);
}

export async function switchAccountAndReopenImport(page: Page, peer: Page, fileName: string) {
  const importUrl = page.url();
  const importPath = new URL(importUrl).pathname;
  const flashes: string[] = [];
  const watch = { fileName, selectors: previousImport, fileInput, emptyHistoryId };
  await page.exposeFunction('reportImportFlash', (detail: string) => flashes.push(detail));
  await page.addInitScript(watchImportFrames, watch);
  await page.evaluate(watchImportFrames, { ...watch, awaitCutover: true });

  const oldMarker = await accountMarker(page);
  expect(oldMarker).toMatch(/^[a-f0-9]{24}$/u);
  const secondTab = await page.context().newPage();
  // Keep the original document in front so the observer samples its frames.
  await page.bringToFront();
  await exchangeAccountCookies(page, peer);
  await secondTab.goto(importUrl);
  await expect(secondTab.getByTestId(emptyHistoryId)).toBeVisible();
  const newMarker = await accountMarker(secondTab);
  expect(newMarker).toMatch(/^[a-f0-9]{24}$/u);
  expect(newMarker).not.toBe(oldMarker);

  const emptyHistory = page.getByTestId(emptyHistoryId);
  await expect
    .poll(
      async () => {
        if (new URL(page.url()).pathname === importPath) return emptyHistory.isVisible();
        return page.getByTestId('staff-page-ready').filter({ visible: true }).first().isVisible();
      },
      { message: 'The old tab must leave import or show the peer’s fresh history' }
    )
    .toBe(true);
  await expectNoPreviousImport(page, fileName);
  expect(flashes, 'Previous import content painted after the account switch').toHaveLength(0);

  // Reopen from the switched tab, so this also checks its own cookies and browser state.
  await page.goto(importUrl);
  await expect(emptyHistory).toBeVisible();
  await expect(page.getByTestId('staff-import-choose').locator(fileInput)).toHaveValue('');
  await expectNoPreviousImportContent(page, fileName);
  expect(flashes, 'Previous import content painted after the account switch').toHaveLength(0);
}
