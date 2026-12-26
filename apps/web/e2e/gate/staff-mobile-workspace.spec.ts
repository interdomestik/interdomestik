import { E2E_CASE_FIXTURES } from '@interdomestik/database';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/auth.fixture';
import { getTenantFromTestInfo } from '../fixtures/auth.project';
import { routes } from '../routes';
import { initializeConsent } from '../utils/consent';
import { gotoApp } from '../utils/navigation';
import { activateRootFontScale } from './staff-case-workspace-presentation';

test.use({ viewport: { width: 390, height: 844 } });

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

async function expectReflow(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => ({
        document: document.documentElement.scrollWidth <= window.innerWidth,
        body: document.body.scrollWidth <= window.innerWidth,
      }))
    )
    .toEqual({ document: true, body: true });
}

async function expectMoreFocusReturn(page: Page, staff: boolean): Promise<void> {
  const nav = page.getByTestId('role-shell-bottom-nav');
  const more = nav.getByRole('button');
  await more.click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('a[href$="/staff/settings"]')).toHaveCount(1);
  await expect(sheet.locator('a[href$="/staff/crm"]')).toHaveCount(staff ? 1 : 0);
  await expect(sheet.locator('a[href$="/staff/sponsors"]')).toHaveCount(staff ? 1 : 0);
  await expect(sheet.getByTestId('sidebar-user-menu-button')).toBeVisible();
  await expectReflow(page);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(more).toBeFocused();
}

/** An account entry of the open sheet leads to its page: the sheet is gone, the page has the focus. */
async function expectAccountEntryOpensPage(page: Page): Promise<void> {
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

test('staff queues stay inside the shared mobile shell', async ({ staffPage: page }, info) => {
  test.setTimeout(180_000);
  await initializeConsent(page);
  await gotoApp(page, routes.staffClaims(info), info, { marker: 'staff-page-ready' });
  const claimsQueue = page.getByTestId('staff-claims-queue');
  const shellMain = page.getByTestId('role-shell').getByRole('main');
  // The same results must show their facts and offer one case action at both widths.
  await page.setViewportSize({ width: 900, height: 844 });
  const row = claimsQueue.getByTestId('staff-claims-row').first();
  const caseLink = row.getByTestId('staff-claims-view');
  await expect(row.getByRole('link')).toHaveCount(1);
  await expect(row).toHaveCSS('display', 'table-row');
  await expect(caseLink).toHaveCSS('text-decoration-line', 'underline');
  const desktopHref = await caseLink.getAttribute('href');
  if (!desktopHref) throw new Error('Expected an addressable seeded staff case');
  const cells = row.locator('td');
  const desktopFacts = await cells.allInnerTexts();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(row).toHaveCSS('display', 'flex');
  await expect(row.getByRole('link')).toHaveCount(1);
  await expect(caseLink).toHaveAttribute('href', desktopHref);
  await page.keyboard.press('Tab');
  await caseLink.focus();
  await expect(caseLink).toBeFocused();
  const hitArea = await caseLink.evaluate(link => {
    const style = getComputedStyle(link, '::after');
    return {
      width: Number.parseFloat(style.width),
      height: Number.parseFloat(style.height),
      outline: style.outlineStyle,
    };
  });
  expect(hitArea.width).toBeGreaterThanOrEqual(44);
  expect(hitArea.height).toBeGreaterThanOrEqual(44);
  expect(hitArea.outline).toBe('solid');
  await expect(cells).toHaveCount(desktopFacts.length);
  for (const [index, fact] of desktopFacts.entries()) {
    // A cell's second line joins its first on the phone, so each line is its own fact.
    for (const line of fact.split('\n').map(part => part.trim())) {
      if (!line) continue;
      await expect(cells.nth(index)).toBeVisible();
      await expect(cells.nth(index)).toContainText(line, { useInnerText: true });
    }
  }

  for (const width of [360, 375, 390, 430, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const nav = page.getByTestId('role-shell-bottom-nav');
    await expect(nav).toBeVisible();
    await expect(nav.getByRole('link')).toHaveCount(4);
    for (const place of ['claims', 'support-handoffs', 'sponsors', 'crm']) {
      await expect(nav.locator(`a[href$="/staff/${place}"]`)).toHaveCount(1);
    }
    await expect(nav.locator('a[href$="/staff/claims"]')).toHaveAttribute('aria-current', 'page');
    for (const target of await nav.locator('a, button').all()) {
      const box = await target.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    const search = shellMain.getByTestId('staff-claims-search-form');
    const input = search.getByTestId('staff-claims-search-input');
    const label = search.locator('label');
    await expect(label).toBeVisible();
    await expect(input).toHaveAccessibleName(await label.innerText());
    const submit = await search.getByTestId('staff-claims-search-submit').boundingBox();
    expect(submit?.height).toBeGreaterThanOrEqual(56);
    await expect(claimsQueue.getByTestId('staff-claim-reference').first()).toBeVisible();
    await expectReflow(page);
    await expectMoreFocusReturn(page, true);
    await nav.locator('a[href$="/staff/support-handoffs"]').click();
    await expect(page.getByTestId('staff-support-handoffs-queue')).toBeVisible();
    await expectReflow(page);
    await nav.locator('a[href$="/staff/claims"]').click();
    // React can briefly retain a hidden streamed copy outside the shell.
    await expect(claimsQueue).toHaveCount(1);
    await expect(shellMain.locator(claimsQueue)).toBeVisible();
    await expectReflow(page);
  }
  await expectAccountEntryOpensPage(page);
  // The last viewport is 320px. Check both native disclosure states at doubled text.
  const baseline = await page.evaluate(() =>
    Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
  );
  await activateRootFontScale(page, baseline);
  await expectReflow(page);
  const filters = shellMain.getByTestId('staff-claims-filters');
  await filters.getByTestId('staff-claims-filters-toggle').click();
  await expect(filters.getByTestId('staff-claims-assignment-filters')).toBeVisible();
  await expectReflow(page);
});

test('assigned staff case stays inside the shared mobile shell', async ({
  staffPage: page,
}, info) => {
  test.setTimeout(120_000);
  // The assigned case fixture is seeded in KS only; other tenants skip this test.
  test.skip(
    getTenantFromTestInfo(info) !== 'ks',
    'Assigned seeded document fixture is maintained in KS; MK seeded cases are unassigned'
  );
  // Existing assigned fixture only; this gate creates no claims, users or messages.
  const claimId = E2E_CASE_FIXTURES.KS_ANCHOR.id;
  await initializeConsent(page);
  await gotoApp(page, routes.staffClaimDetail(claimId, info), info, {
    marker: 'staff-claim-detail-ready',
  });
  // Cached routes stay mounted but hidden, so only the visible workspace is the page under test.
  const workspace = page.getByTestId('staff-claim-detail-ready').filter({ visible: true });
  await expect(workspace.getByTestId('messaging-panel')).toBeVisible();
  await expect(workspace.getByTestId('staff-claim-reply-guidance')).toBeVisible();
  const audience = workspace.getByTestId('messaging-public-audience');
  const toggle = workspace.getByTestId('internal-note-toggle');
  const privateGuidance = workspace.getByTestId('staff-claim-internal-note-guidance');
  await expect(privateGuidance).toHaveCount(0);
  await expect(audience).toBeVisible();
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
      const box = await workspace.getByTestId(control).boundingBox();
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

  // At 320px, change only the audience of an empty draft. Status notes stay public.
  await toggle.click();
  await expect(audience).toHaveCount(0);
  await expect(workspace.getByTestId('messaging-internal-audience')).toBeVisible();
  await expect(privateGuidance).toBeVisible();
  await expect(workspace.getByTestId('staff-status-note-audience')).toBeVisible();
  await expectReflow(page);
  await toggle.click();
  await expect(audience).toBeVisible();

  await expect(privateGuidance).toHaveCount(0);

  // A reduced viewport models keyboard space; hardware keyboard behavior needs device proof.
  await page.setViewportSize({ width: 390, height: 400 });
  const note = workspace.locator('#claim-status-note');
  const save = workspace.getByTestId('staff-update-claim-button');
  // Enable Save with an unsaved synthetic note; never submit it.
  await note.fill('M1.3 synthetic mobile visibility check (unsaved)');
  await expect(save).toBeEnabled();
  await note.focus();
  await expect(note).toBeFocused();
  await expect(page.getByTestId('role-shell-bottom-nav')).toBeHidden();
  await expect
    .poll(() =>
      page
        .locator('[data-testid="role-shell"] > div > header')
        .evaluate(element => getComputedStyle(element).position)
    )
    .toBe('static');
  for (const control of [note, save]) {
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeVisible();
    await expect
      .poll(() =>
        control.evaluate(element => {
          const box = element.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return hit === element || (hit !== null && element.contains(hit));
        })
      )
      .toBe(true);
  }
  // Pointer down blurs the note; the yielded chrome must hold until the gesture ends, or a
  // returning sticky header can take the pointer up. Released off Save, so nothing submits.
  const header = page.locator('[data-testid="role-shell"] > div > header');
  await note.focus();
  const saveBox = await save.boundingBox();
  expect(saveBox).not.toBeNull();
  await page.mouse.move(saveBox!.x + saveBox!.width / 2, saveBox!.y + saveBox!.height / 2);
  await page.mouse.down();
  expect(await header.evaluate(element => getComputedStyle(element).position)).toBe('static');
  await page.mouse.move(2, 2);
  await page.mouse.up();
  await expect.poll(() => header.evaluate(e => getComputedStyle(e).position)).not.toBe('static');
  await note.focus();
  await page.keyboard.press('Tab');
  await expect(save).toBeFocused();
  await expectReflow(page);
});

test('branch-manager mobile detail retains read-only controls and permitted navigation', async ({
  branchManagerPage: page,
}, info) => {
  test.setTimeout(120_000);
  await initializeConsent(page);
  await gotoApp(page, routes.staffClaims(info), info, { marker: 'staff-page-ready' });
  await expectMoreFocusReturn(page, false);
  const permittedCases = page.getByTestId('staff-claims-view').filter({ visible: true });
  expect(await permittedCases.count()).toBeGreaterThan(0);
  await permittedCases.first().click();
  await expect(
    page.getByTestId('staff-claim-detail-ready').filter({ visible: true })
  ).toBeVisible();

  for (const width of [360, 390, 430, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByTestId('staff-claim-readonly-notice')).toBeVisible();
    for (const marker of [
      'staff-claim-detail-actions',
      'staff-claim-detail-messaging',
      'messaging-panel',
      'message-input',
      'send-message-button',
      'staff-information-request-form',
      'staff-assign-claim-button',
    ]) {
      await expect(page.getByTestId(marker)).toHaveCount(0);
    }
    const sectionNav = page.getByTestId('staff-claim-workspace-nav');
    await expect(sectionNav.locator('a[href="#staff-claim-handling"]')).toHaveCount(0);
    await expect(sectionNav.locator('a[href="#staff-claim-messages"]')).toHaveCount(0);
    await expect(sectionNav.locator('a[href="#staff-claim-case-basis"]')).toHaveCount(0);
    await expect(sectionNav.locator('a[href="#staff-claim-procedure"]')).toHaveCount(0);
    await expect(
      page.getByTestId('staff-claim-detail-ready').filter({ visible: true }).locator('form')
    ).toHaveCount(0);
    await expectMoreFocusReturn(page, false);
    await expectReflow(page);
  }
});
