import { openMemberCaseSection } from './member-case-section.fixture';
import { E2E_PASSWORD, E2E_USERS } from '@interdomestik/database';
import type { Page, TestInfo } from '@playwright/test';
import sq from '../../src/messages/sq/claims.json';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { storedBesideAccountMark } from './test/browser-store';
// prettier-ignore
const facts = { category: 'vehicle', counterparty: 'P00 test operator', date: '2026-07-20', issue: 'collision', outcome: 'repair', summary: 'Bounded vehicle preparation facts.' };
const pilotHeaders = { 'x-tenant-id': 'tenant_ks' };
const sqCopy = JSON.parse(sq.claims.draftIntakeCopy) as Record<string, string>;
// prettier-ignore
const visibleIntake = (page: Page) => page.locator('[data-testid="claim-draft-intake"]:visible').first();
async function fillSupportedDraft(page: Page) {
  const intake = visibleIntake(page);
  const panel = intake.getByTestId('claim-draft-main-panel');
  await intake.getByTestId(`claim-draft-category-${facts.category}`).click();
  await intake.getByTestId('claim-draft-category-continue').click();
  await panel.locator('select').nth(0).selectOption(facts.issue);
  await panel.locator('input[type="date"]').fill(facts.date);
  await panel.locator('input[type="text"]').fill(facts.counterparty);
  await panel.locator('select').nth(1).selectOption(facts.outcome);
  await panel.locator('textarea').fill(facts.summary);
  await panel.locator('button').last().click();
  await expect(intake.getByTestId('claim-draft-dormant-preview')).toBeVisible();
}
async function expectPreservedFacts(intake: ReturnType<typeof visibleIntake>) {
  const reviewedFacts = intake.getByTestId('claim-draft-dormant-preview').locator('dd');
  await expect(reviewedFacts).toHaveCount(6);
  for (const index of [0, 1, 4]) await expect(reviewedFacts.nth(index)).not.toBeEmpty();
  await expect(reviewedFacts.nth(2)).toHaveText(facts.date);
  await expect(reviewedFacts.nth(3)).toHaveText(facts.counterparty);
  await expect(reviewedFacts.nth(5)).toHaveText(facts.summary);
}

async function expectMobileReceipt(page: Page, claimNumber: string) {
  const receipt = page.getByTestId('claim-created-success');
  const number = receipt.getByText(claimNumber, { exact: true });
  const open = receipt.getByRole('link');
  const root = page.locator('html');
  const previous = await root.evaluate(element => element.style.fontSize);
  const viewport = page.viewportSize();
  try {
    for (const [width, size] of [
      [320, previous],
      [320, '200%'],
      [360, previous],
      [375, previous],
      [390, previous],
    ] as const) {
      await page.setViewportSize({ width, height: 800 });
      await root.evaluate((element, value) => {
        element.style.fontSize = value;
      }, size);
      await expect(number).toBeVisible();
      for (const part of [receipt, number, open]) {
        const fits = await part.evaluate(element => {
          const { left, right } = element.getBoundingClientRect();
          return (
            left >= -0.5 &&
            right <= innerWidth + 0.5 &&
            element.scrollWidth <= element.clientWidth + 1
          );
        });
        expect(fits, `Receipt at ${width}px with ${size || 'normal'} text`).toBe(true);
      }
      expect((await open.boundingBox())?.height).toBeGreaterThanOrEqual(56);
      await open.click({ trial: true });
    }
  } finally {
    await root.evaluate((element, value) => {
      element.style.fontSize = value;
    }, previous);
    if (viewport) await page.setViewportSize(viewport);
  }
}

async function resumeSavedDraft(page: Page, draftId: string) {
  const intake = visibleIntake(page);
  await intake.getByTestId('free-start-manage-open').click();
  const resume = page.getByTestId(`free-start-resume-${draftId}`);
  await expect(resume).toBeVisible();
  await resume.click();
  await expectPreservedFacts(intake);
  return intake;
}
async function freshLogin(page: Page, origin: string, loginPath: string) {
  const response = await page.request.post(`${origin}/api/auth/sign-in/email`, {
    // prettier-ignore
    data: { email: E2E_USERS.KS_MEMBER.email, password: E2E_PASSWORD, additionalData: { tenantId: 'tenant_ks' } },
    headers: { Origin: origin, Referer: `${origin}${loginPath}`, ...pilotHeaders },
  });
  expect(response.ok()).toBe(true);
}
function resolveIdaTarget(testInfo: TestInfo) {
  const locale = routes.getLocale(testInfo);
  const configured = process.env.IDA_HOST?.trim() || 'ida.127.0.0.1.nip.io:3000';
  const authority = new URL(configured.includes('://') ? configured : `http://${configured}`).host;
  const baseURL = `http://${authority}/${locale}`;
  return {
    origin: new URL(baseURL).origin,
    testInfo: {
      ...testInfo,
      project: { ...testInfo.project, use: { ...testInfo.project.use, baseURL } },
    } as TestInfo,
  };
}
test.describe('IDA-UI03a2-B5 existing-case copy truth', () => {
  test('preserves the independent source through re-entry', async ({ browser }, testInfo) => {
    // prettier-ignore
    test.skip(testInfo.project.name !== 'gate-ks-sq', 'Canonical residue is bounded to one project');
    const ida = resolveIdaTarget(testInfo);
    const consentOrigin = new URL(ida.origin);
    // prettier-ignore
    const consentCookie = { domain: consentOrigin.hostname, expires: -1, httpOnly: false, name: 'cookie_consent', path: '/', sameSite: 'Lax' as const, secure: consentOrigin.protocol === 'https:', value: 'necessary' };
    // prettier-ignore
    const primaryContext = await browser.newContext({ extraHTTPHeaders: pilotHeaders, storageState: { cookies: [consentCookie], origins: [] } });
    const page = await primaryContext.newPage();
    try {
      await freshLogin(page, ida.origin, routes.login(ida.testInfo));
      await gotoApp(page, routes.memberMembership(ida.testInfo), ida.testInfo, {
        marker: 'membership-page-ready',
      });
      await expect(
        page
          .getByTestId('role-shell')
          .getByTestId('membership-summary-status')
          .filter({ hasText: /active|aktiv|актив/i })
          .filter({ visible: true })
      ).toBeVisible();
      await gotoApp(page, routes.memberNewClaim(ida.testInfo), ida.testInfo, {
        marker: 'new-claim-page-ready',
      });
      const intake = visibleIntake(page);
      await expect(intake.getByTestId('claim-draft-category-injury')).toHaveCount(0);
      await fillSupportedDraft(page);
      await expect(intake.getByTestId('account-draft-status')).toHaveAttribute(
        'data-state',
        'saved'
      );
      await expect(intake.getByTestId('claim-draft-submit')).toBeEnabled();
      await expectPreservedFacts(intake);
      await intake.getByTestId('free-start-manage-open').click();
      const savedResume = page.locator('[data-testid^="free-start-resume-"]').first();
      // prettier-ignore
      const exactDraftId = (await savedResume.getAttribute('data-testid'))?.replace('free-start-resume-', '');
      if (!exactDraftId) throw new Error('saved_draft_id_missing');
      // prettier-ignore
      const freshContext = await browser.newContext({ extraHTTPHeaders: pilotHeaders, storageState: { cookies: [consentCookie], origins: [] } });
      const resumedPage = await freshContext.newPage();
      try {
        await freshLogin(resumedPage, ida.origin, routes.login(ida.testInfo));
        await gotoApp(resumedPage, routes.memberNewClaim(ida.testInfo), ida.testInfo, {
          marker: 'new-claim-page-ready',
        });
        expect(await storedBesideAccountMark(resumedPage)).toEqual([]);
        const resumedIntake = await resumeSavedDraft(resumedPage, exactDraftId);
        const submit = resumedIntake.getByTestId('claim-draft-submit');
        await expect(submit).toBeEnabled();
        await submit.click();
        const success = resumedPage.getByTestId('claim-created-success');
        await expect(success).toContainText(sq.claims.wizard.submit_success, { timeout: 15_000 });
        const claimNumber = await success.getAttribute('data-claim-number');
        expect(claimNumber).toMatch(/^CLM-[A-Z0-9]{2,10}-\d{4}-\d{6}$/);
        if (!claimNumber) throw new Error('Missing receipt reference');
        await expect(success.getByText(claimNumber, { exact: true })).toBeVisible();
        testInfo.annotations.push({
          type: 'permanent-residue',
          description: `Canonical claim ${claimNumber} and normal member notification retained; source draft ${exactDraftId} retained.`,
        });
        const claimLink = success.locator('a');
        const claimHref = await claimLink.getAttribute('href');
        expect(claimHref).toMatch(
          new RegExp(`^/${routes.getLocale(ida.testInfo)}/member/claims/fsd_[a-f0-9]{64}$`)
        );
        await expectMobileReceipt(resumedPage, claimNumber);
        await claimLink.click();
        await openMemberCaseSection(resumedPage, '[data-testid="member-claim-progress-summary"]');
        await expect(resumedPage.getByTestId('member-claim-progress-summary')).toBeVisible();
        await gotoApp(resumedPage, routes.memberNewClaim(ida.testInfo), ida.testInfo, {
          marker: 'new-claim-page-ready',
        });
        const retainedIntake = await resumeSavedDraft(resumedPage, exactDraftId);
        const restored = retainedIntake.getByTestId('claim-created-success');
        await expect(restored).toContainText(sqCopy.existingCaseSuccess);
        await expect(restored).toHaveAttribute('data-claim-number', claimNumber);
        await expect(restored.getByText(claimNumber, { exact: true })).toBeVisible();
        await expect(restored.locator('a')).toHaveAttribute('href', claimHref!);
        await expect(retainedIntake.getByTestId('claim-draft-submit')).toHaveCount(0);
      } finally {
        await freshContext.close();
      }
    } finally {
      await primaryContext.close();
    }
  });
});
