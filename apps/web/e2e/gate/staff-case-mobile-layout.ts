import { expect, type Locator, type Page } from '@playwright/test';
import { expectReflow } from './staff-case-workspace-presentation';

const WORKSPACE_SECTIONS = [
  'staff-claim-handling',
  'staff-claim-requests',
  'staff-claim-documents',
  'staff-claim-messages',
  'staff-claim-case-basis',
  'staff-claim-procedure',
  'staff-claim-context',
  'staff-status-history',
] as const;

export async function expectStaffCaseWords(workspace: Locator) {
  const firstScreenWords = await workspace.evaluate(root => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let words = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement?.closest('details:not([open]) > :not(summary), .sr-only')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      if (Array.from(range.getClientRects()).some(rect => rect.height && rect.top < innerHeight)) {
        words += node.textContent?.trim().split(/\s+/u).filter(Boolean).length ?? 0;
      }
    }
    return words;
  });
  expect(firstScreenWords).toBeLessThanOrEqual(90);
}

export async function expectStaffCaseLayout(page: Page, workspace: Locator) {
  for (const width of [360, 375, 390, 430, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expectReflow(page);
    const picker = await workspace.locator('#claim-status-select').boundingBox();
    expect(picker?.height).toBeGreaterThanOrEqual(44);
    expect(picker?.width).toBeGreaterThanOrEqual(44);
    for (const control of [
      'staff-assign-claim-button',
      'staff-update-claim-button',
      'send-message-button',
    ]) {
      const box = await workspace.getByTestId(control).filter({ visible: true }).boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(56);
    }
    const sectionNav = workspace.getByTestId('staff-claim-workspace-nav');
    await expect(sectionNav.getByRole('link')).toHaveCount(WORKSPACE_SECTIONS.length);
    for (const section of WORKSPACE_SECTIONS) {
      const link = sectionNav.locator(`a[href="#${section}"]`);
      await expect(link).toHaveCount(1);
      await link.click();
      const target = workspace.locator(`[id="${section}"]`);
      await expect(target).toBeVisible();
      await expect
        .poll(() =>
          target.evaluate(element => {
            const header = document.querySelector('[data-testid="role-shell"] > div > header');
            return (
              element.getBoundingClientRect().top - (header?.getBoundingClientRect().bottom ?? 0)
            );
          })
        )
        .toBeGreaterThanOrEqual(0);
    }
  }
}
