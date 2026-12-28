import { openStaffCaseRow } from './staff-case-disclosures';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { resolveSeededClaimContext } from '../utils/seeded-claim-context';
import { gotoApp } from '../utils/navigation';
import { assertDossierLinkContrast } from './staff-case-workspace-contrast';
import {
  activateRootFontScale,
  expectAnchorBelowStickyHeader,
  expectNoHorizontalOverflow,
  navLink,
  presentationMetrics,
  recordPresentation,
  regionOrder,
  visible,
  workspaceTextSizes,
  type WorkspaceTextSizes,
} from './staff-case-workspace-presentation';

const WORKSPACE_REGIONS = [
  'staff-claim-handling',
  'staff-claim-messages',
  'staff-claim-requests',
  'staff-claim-context',
  'staff-status-history',
] as const;

const MANAGER_REGIONS = ['staff-claim-requests', 'staff-claim-context', 'staff-status-history'];

// The shipped banner owns exactly one necessary-only control, so the real decline control is
// used inside the real banner. Nothing here bypasses auth or privacy: it makes the minimal
// necessary-only choice, asserts the control is unique and verifies the banner is dismissed.
const CONSENT_BANNER_SELECTOR = '[data-testid="cookie-consent-banner"]';
const CONSENT_DECLINE_SELECTOR = '[data-testid="cookie-consent-decline"]';

async function chooseNecessaryCookies(page: Page): Promise<string> {
  const banner = page.locator(CONSENT_BANNER_SELECTOR).filter({ visible: true });
  if ((await banner.count()) === 0) return 'no-consent-banner-present';

  await expect(banner).toHaveCount(1);
  const decline = banner.locator(CONSENT_DECLINE_SELECTOR).filter({ visible: true });
  await expect(decline).toHaveCount(1);
  await decline.click();
  await expect(page.locator(CONSENT_BANNER_SELECTOR)).toHaveCount(0);
  return `necessary-only:${CONSENT_DECLINE_SELECTOR}`;
}

async function expectDossierLinkContrast(page: Page) {
  const links = visible(page, 'staff-claim-workspace-nav-link');
  await links.evaluateAll(assertDossierLinkContrast);
}

test.describe('Staff case workspace', () => {
  test('assigned staff get handling work before secondary context on desktop and at 320 CSS width', async ({
    staffPage: page,
  }, testInfo) => {
    const { claimId } = await resolveSeededClaimContext(testInfo);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 800 });

    await gotoApp(page, routes.staffClaimDetail(claimId, testInfo), testInfo, {
      marker: 'staff-claim-detail-ready',
    });
    const consent = await chooseNecessaryCookies(page);
    testInfo.annotations.push({ type: 'cookie-choice', description: consent });

    const nonGetRequests: string[] = [];
    page.on('request', request => {
      if (request.method() !== 'GET') nonGetRequests.push(`${request.method()} ${request.url()}`);
    });

    expect(
      await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    ).toBe(true);

    // Exactly one visible workspace, header and control: uniqueness is asserted, not masked.
    await expect(visible(page, 'staff-claim-detail-ready')).toHaveCount(1);
    await expect(visible(page, 'staff-claim-workspace-header')).toHaveCount(1);
    await expect(visible(page, 'staff-claim-workspace-reference')).toHaveCount(1);
    await navLink(page, 'staff-claim-handling').focus();
    await expect(visible(page, 'staff-claim-workspace-nav')).toHaveCount(1);
    await expect(visible(page, 'staff-claim-workspace-back')).toHaveCount(1);
    await expect(visible(page, 'staff-claim-detail-actions')).toHaveCount(1);
    await expect(visible(page, 'staff-claim-requests')).toHaveCount(1);
    await expect(visible(page, 'staff-claim-detail-messaging')).toHaveCount(1);
    const publicPanel = page.getByTestId('messaging-panel');
    const internalToggle = page.getByTestId('internal-note-toggle');
    await openStaffCaseRow(publicPanel);
    await openStaffCaseRow(page.getByTestId('staff-claim-detail-member'));
    const toggle = visible(page, 'internal-note-toggle');
    const privateGuidance = visible(page, 'staff-claim-internal-note-guidance');
    await expect(visible(page, 'messaging-public-audience')).toHaveCount(1);
    await expect(privateGuidance).toHaveCount(0);
    await openStaffCaseRow(publicPanel, false);
    await openStaffCaseRow(internalToggle);
    await toggle.click();
    await expect(privateGuidance).toHaveCount(1);
    await expect(visible(page, 'messaging-public-audience')).toHaveCount(0);
    await toggle.click();
    await openStaffCaseRow(internalToggle, false);
    await openStaffCaseRow(publicPanel);
    await expect(visible(page, 'messaging-public-audience')).toHaveCount(1);
    await expect(privateGuidance).toHaveCount(0);
    await expect(visible(page, 'staff-claim-context')).toHaveCount(1);
    for (const section of WORKSPACE_REGIONS) {
      await expect(navLink(page, section)).toHaveCount(1);
    }
    expect(await regionOrder(page, WORKSPACE_REGIONS)).toEqual([...WORKSPACE_REGIONS]);

    await expectDossierLinkContrast(page);
    const desktop = await recordPresentation(page, testInfo, 'desktop');
    expectNoHorizontalOverflow(desktop);

    // Every destination is keyboard-activated and proven by measured geometry against the real
    // sticky header, not by the URL hash or DOM visibility alone.
    for (const section of WORKSPACE_REGIONS) {
      await expectAnchorBelowStickyHeader(page, testInfo, section, 'desktop');
    }

    await page.setViewportSize({ width: 390, height: 844 });
    expectNoHorizontalOverflow(await presentationMetrics(page));

    await page.setViewportSize({ width: 320, height: 720 });
    await expect(visible(page, 'staff-claim-detail-ready')).toHaveCount(1);
    expect(await regionOrder(page, WORKSPACE_REGIONS)).toEqual([...WORKSPACE_REGIONS]);
    const mobile = await recordPresentation(page, testInfo, '320');
    expect(mobile.viewport.width).toBeLessThanOrEqual(320);
    expectNoHorizontalOverflow(mobile);

    for (const section of WORKSPACE_REGIONS) {
      await expectAnchorBelowStickyHeader(page, testInfo, section, '320');
    }

    // CSS text scaling only, activated from the measured baseline and awaited as a computed
    // condition: native browser zoom is not exercised and nothing is persisted.
    const baselineTextSizes = await workspaceTextSizes(page);
    const targetRootFontPx = await activateRootFontScale(page, mobile.rootFontSizePx);
    const enlargedTextSizes = await workspaceTextSizes(page);
    const textScale = {
      baselineRootFontPx: mobile.rootFontSizePx,
      targetRootFontPx,
      baselineTextSizes,
      enlargedTextSizes,
    };
    await testInfo.attach('staff-case-workspace-320-text-scale', {
      body: JSON.stringify(textScale, null, 2),
      contentType: 'application/json',
    });
    const enlarged = await recordPresentation(page, testInfo, '320-enlarged');
    expect(enlarged.rootFontSizePx).toBe(targetRootFontPx);
    expect(enlarged.viewport.width).toBe(mobile.viewport.width);
    for (const [key, before] of Object.entries(baselineTextSizes)) {
      const after = enlargedTextSizes[key as keyof WorkspaceTextSizes];
      if (before === null || after === null) {
        testInfo.annotations.push({ type: 'text-scale-sample', description: `${key} missing` });
        continue;
      }
      expect(after).toBeGreaterThan(before);
    }
    await expect(visible(page, 'staff-claim-workspace-nav')).toHaveCount(1);
    expectNoHorizontalOverflow(enlarged);
    const handlingLink = navLink(page, 'staff-claim-handling');
    await handlingLink.focus();
    await expect(handlingLink).toBeFocused();
    expectNoHorizontalOverflow(await presentationMetrics(page));
    await openStaffCaseRow(page.getByTestId('staff-assignment-select'));
    const assignment = visible(page, 'staff-assignment-select');
    if ((await assignment.inputValue()) === '') {
      const prompt = page.locator('#staff-assignment-prompt').filter({ visible: true });
      await expect(prompt).toBeVisible();
      await expect(assignment).toHaveAccessibleDescription(await prompt.innerText());
      expect(
        await prompt.evaluate(
          el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight
        )
      ).toBe(true);
    }

    // The compact header is tallest here, so enlarged text is where occlusion would surface.
    for (const section of WORKSPACE_REGIONS) {
      await expectAnchorBelowStickyHeader(page, testInfo, section, '320-enlarged');
    }
    await expect(visible(page, 'staff-claim-context')).toHaveCount(1);

    await testInfo.attach('staff-case-workspace-non-get-requests', {
      body: JSON.stringify(nonGetRequests, null, 2),
      contentType: 'application/json',
    });
    expect(
      nonGetRequests.filter(entry => /\/api\/(claims|messages|information-requests)/.test(entry))
    ).toEqual([]);
  });

  test('branch managers keep read-only context without handling or message destinations', async ({
    branchManagerPage: page,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 800 });

    await gotoApp(page, routes.staffClaims(testInfo), testInfo, {
      marker: 'staff-page-ready',
    });
    testInfo.annotations.push({
      type: 'cookie-choice',
      description: await chooseNecessaryCookies(page),
    });

    // Discovery only: the queue lists every record this manager may already read, and any one of
    // them proves the read-only workspace. The choice is scoped to visible permitted rows and is
    // recorded; it is never used to tolerate duplicate detail controls below.
    const queueEntries = page.getByTestId('staff-claims-view').filter({ visible: true });
    const queueCount = await queueEntries.count();
    expect(queueCount).toBeGreaterThan(0);
    testInfo.annotations.push({
      type: 'queue-entry-choice',
      description: `first of ${queueCount} visible permitted queue records`,
    });
    await queueEntries.first().click();

    await expect(visible(page, 'staff-claim-detail-ready')).toHaveCount(1);
    await expect(visible(page, 'staff-claim-readonly-notice')).toHaveCount(1);
    await expect(page.getByTestId('staff-case-next-action')).toHaveCount(0);
    await expect(navLink(page, 'staff-claim-handling')).toHaveCount(0);
    await expect(navLink(page, 'staff-claim-messages')).toHaveCount(0);
    await expect(page.getByTestId('staff-claim-detail-actions')).toHaveCount(0);
    await expect(page.getByTestId('staff-claim-detail-messaging')).toHaveCount(0);
    await expect(page.getByTestId('staff-claim-internal-note-guidance')).toHaveCount(0);
    await expect(page.getByTestId('staff-claim-reassignment-guidance')).toHaveCount(0);
    await expect(page.getByTestId('staff-information-request-form')).toHaveCount(0);

    await navLink(page, 'staff-claim-context').focus();
    await openStaffCaseRow(page.getByTestId('staff-claim-detail-member'));
    for (const section of MANAGER_REGIONS) {
      await expect(navLink(page, section)).toHaveCount(1);
    }
    await expect(visible(page, 'staff-claim-detail-member')).toHaveCount(1);
    await expect(visible(page, 'staff-claim-detail-agent')).toHaveCount(1);
    expect(await regionOrder(page, WORKSPACE_REGIONS)).toEqual(MANAGER_REGIONS);

    await expectDossierLinkContrast(page);
    const desktop = await recordPresentation(page, testInfo, 'branch-manager-desktop');
    expectNoHorizontalOverflow(desktop);

    for (const section of MANAGER_REGIONS) {
      await expectAnchorBelowStickyHeader(page, testInfo, section, 'branch-manager-desktop');
    }

    await page.setViewportSize({ width: 320, height: 720 });
    await expect(visible(page, 'staff-claim-detail-ready')).toHaveCount(1);
    expect(await regionOrder(page, WORKSPACE_REGIONS)).toEqual(MANAGER_REGIONS);
    const mobile = await recordPresentation(page, testInfo, 'branch-manager-320');
    expect(mobile.viewport.width).toBeLessThanOrEqual(320);
    expectNoHorizontalOverflow(mobile);

    for (const section of MANAGER_REGIONS) {
      await expectAnchorBelowStickyHeader(page, testInfo, section, 'branch-manager-320');
    }
  });
});
