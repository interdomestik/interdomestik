import type { Page } from '@playwright/test';
import { expect } from './wp18-member-import.fixture';

const previousImport = [
  '[data-testid="staff-import-chosen-file"]',
  '[data-testid="staff-import-eligible"]',
  '[data-testid="staff-import-history-row"]',
].join(', ');
const fileInput = 'input[type="file"]';

function watchImportFrames({
  fileName,
  selectors,
  fileInput,
  focus = false,
}: {
  fileName: string;
  selectors: string;
  fileInput: string;
  focus?: boolean;
}) {
  const browser = window as unknown as Window & {
    reportImportFlash: (detail: string) => Promise<void>;
  };

  function inspectFrame() {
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
  if (focus) window.dispatchEvent(new Event('focus'));
}

export async function switchAccountAndReopenImport(page: Page, peer: Page, fileName: string) {
  const importUrl = page.url();
  const importPath = new URL(importUrl).pathname;
  const flashes: string[] = [];
  const watch = { fileName, selectors: previousImport, fileInput };
  await page.exposeFunction('reportImportFlash', (detail: string) => flashes.push(detail));
  await page.addInitScript(watchImportFrames, watch);

  const cookies = await peer.context().cookies();
  await page.context().clearCookies();
  await page.context().addCookies(cookies);
  // Arm the observer in the same browser task as focus, before the first subsequent frame.
  await page.evaluate(watchImportFrames, { ...watch, focus: true });

  const emptyHistory = page.getByTestId('staff-import-history-empty');
  await expect
    .poll(
      async () => {
        if (new URL(page.url()).pathname === importPath) return emptyHistory.isVisible();
        return page.getByTestId('staff-page-ready').filter({ visible: true }).first().isVisible();
      },
      { message: 'The old tab must leave import or show the peer’s fresh history' }
    )
    .toBe(true);
  await expect(page.locator(previousImport)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(fileName, { useInnerText: true });
  const selectedFiles = await page
    .locator(fileInput)
    .evaluateAll(inputs =>
      inputs.flatMap(input =>
        Array.from((input as HTMLInputElement).files ?? [], file => file.name)
      )
    );
  expect(selectedFiles).toEqual([]);
  expect(flashes, 'Previous import content painted after the account switch').toEqual([]);

  // Reopen from the switched tab, so this also checks its own cookies and browser state.
  await page.goto(importUrl);
  await expect(emptyHistory).toBeVisible();
  await expect(page.getByTestId('staff-import-choose').locator(fileInput)).toHaveValue('');
  await expect(page.locator(previousImport)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(fileName, { useInnerText: true });
  expect(flashes, 'Previous import content painted after the account switch').toEqual([]);
}
