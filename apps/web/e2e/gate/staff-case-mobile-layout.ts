import { expect, type Locator, type Page } from '@playwright/test';
import { expectReflow } from './staff-case-workspace-presentation';
import { runSequentially } from '../utils/run-sequentially';

// The section index is a focus-revealed nav, separate from the case disclosures.
const WORKSPACE_ROWS = {
  Assignment: '#staff-case-assignment',
  Status: '#claim-status-select',
  'Agreement group': '[data-testid="staff-assignee-case-actions"]',
  'Recovery decision': '[data-testid="staff-recovery-decision-summary"]',
  'Escalation agreement': '[data-testid="staff-escalation-agreement-summary"]',
  'No-fee evidence': '[data-testid="staff-no-fee-evidence-section"]',
  'Member message': '[data-testid="messaging-panel"]',
  'Internal note': '[data-testid="internal-note-toggle"]',
  'Information requests': '#staff-claim-requests',
  Documents: '#staff-claim-documents',
  'Office contact': '[data-testid="office-agent-contact-panel"]',
  'Case basis': '#staff-claim-case-basis',
  Authorities:
    '[data-testid="staff-case-register"] details details > div > section:not([id])[aria-labelledby]',
  'Court and procedure': '#staff-claim-procedure',
  'Case context': '#staff-claim-context',
  'Status history': '#staff-status-history',
} as const;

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

export async function expectStaffCaseRows(page: Page, workspace: Locator) {
  await page.setViewportSize({ width: 320, height: 844 });
  const summaries = workspace.locator('details[data-case-disclosure] > summary');
  const rows = Object.entries(WORKSPACE_ROWS);
  await expect(summaries).toHaveCount(rows.length);
  await expectReflow(page);
  await runSequentially(rows, async ([name, selector]) => {
    const content = workspace.locator(selector);
    await expect(content, name).toHaveCount(1);
    const row = content.locator('xpath=ancestor::details[@data-case-disclosure][1]');
    const summary = row.locator(':scope > summary');
    await expect(row, name).toHaveJSProperty('open', false);
    const parents = await row.locator('xpath=ancestor::details[@data-case-disclosure]').all();
    await runSequentially(parents, async parent => {
      await parent.locator(':scope > summary').press('Enter');
      await expect(parent).toHaveJSProperty('open', true);
    });
    await expect(summary, name).toBeVisible();
    await summary.press('Enter');
    await expect(row).toHaveJSProperty('open', true);
    await expect(content, name).toBeVisible();
    await expectReflow(page);
    await summary.click();
    await expect(row).toHaveJSProperty('open', false);
    parents.reverse();
    await runSequentially(parents, async parent => {
      await parent.locator(':scope > summary').click();
      await expect(parent).toHaveJSProperty('open', false);
    });
  });
}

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
  await runSequentially([360, 375, 390, 430, 320], async width => {
    await page.setViewportSize({ width, height: 844 });
    await expectReflow(page);
    const picker = await workspace.locator('#claim-status-select').boundingBox();
    expect(picker?.height).toBeGreaterThanOrEqual(44);
    expect(picker?.width).toBeGreaterThanOrEqual(44);
    const controls = [
      'staff-assign-claim-button',
      'staff-update-claim-button',
      'send-message-button',
    ];
    await runSequentially(controls, async control => {
      const box = await workspace.getByTestId(control).filter({ visible: true }).boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(56);
    });
    const sectionNav = workspace.getByTestId('staff-claim-workspace-nav');
    await expect(sectionNav.getByRole('link')).toHaveCount(WORKSPACE_SECTIONS.length);
    await runSequentially(WORKSPACE_SECTIONS, async section => {
      const link = sectionNav.locator(`a[href="#${section}"]`);
      await expect(link).toHaveCount(1);
      await link.focus();
      await expect(link).toBeFocused();
      await expect(link).toBeVisible();
      await link.press('Enter');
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
    });
  });
}
