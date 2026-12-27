import { openStaffCaseRow } from './staff-case-disclosures';
import { openMemberCaseSection } from './member-case-section.fixture';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import sq from '../../src/messages/sq/claims.json';
import { withInformationRequestFixture } from './information-request.fixture';
import {
  READ_RECOVERY_TIMEOUT_MS,
  test,
  type ExpectRead,
} from './information-request-read-assertion.fixture';
import {
  installInformationRequestReadSeam,
  settleFrames,
  watchPostBodies,
  type InformationRequestReadSeam,
  type ReadResultAudience,
  type ReadSeamCounts,
  type ReadSeamMode,
} from './information-request-read-result.fixture';
import { expectRecoveryContained } from './information-request-read-layout';
import { visible } from './staff-case-workspace-presentation';

// Injected serialized read-result faults over the real Next router.refresh() transport. This is
// not a database failure: a genuinely thrown server read is covered by the page unit tests.
const PROJECT = 'gate-ks-sq';
const RETRY_NAME = 'Provoni përsëri';
const DRAFT_PREFIX = 's7-read-recovery-draft';
const NAV_MARK = '__s7ReadRecoveryNativeNavigation';
type Draft = { field: Locator; value: string };
type Scenario = {
  queue: (testInfo: TestInfo) => string;
  detail: (claimId: string, testInfo: TestInfo) => string;
  ready: (page: Page) => Locator;
  messaging: (page: Page) => Locator;
};
type Context = {
  page: Page;
  audience: ReadResultAudience;
  seam: InformationRequestReadSeam;
  url: string;
  drafts: Draft[];
  recovery: Locator;
  retry: Locator;
  status: Locator;
  cards: Locator;
  failureText: string;
};

const SCENARIOS: Record<ReadResultAudience, Scenario> = {
  member: {
    queue: info => routes.memberClaims(info),
    detail: (claimId, info) => routes.memberClaimDetail(claimId, info),
    ready: page => visible(page, 'member-claim-progress-summary'),
    messaging: page => visible(page, 'messaging-panel'),
  },
  staff: {
    queue: info => routes.staffClaims(info),
    detail: (claimId, info) => routes.staffClaimDetail(claimId, info),
    ready: page => visible(page, 'staff-claim-detail-ready'),
    messaging: page => visible(page, 'messaging-panel'),
  },
};

async function fillDrafts(page: Page, audience: ReadResultAudience): Promise<Draft[]> {
  if (audience === 'staff') await openStaffCaseRow(page.getByTestId('messaging-panel'));
  const messaging = SCENARIOS[audience].messaging(page);
  await expect(messaging).toHaveCount(1);
  const textbox = messaging.getByRole('textbox');
  await expect(textbox).toHaveCount(1);
  const drafts: Draft[] = [{ field: textbox, value: `${DRAFT_PREFIX}-${audience}-message` }];
  if (audience === 'staff') {
    await openStaffCaseRow(page.getByTestId('staff-information-request-form'));
    const form = visible(page, 'staff-information-request-form');
    await expect(form).toHaveCount(1);
    for (const name of ['requestedInformation', 'explanationForMember', 'dueAt']) {
      const field = form.locator(`[name="${name}"]`);
      await expect(field).toHaveCount(1);
      const dated = (await field.getAttribute('type')) === 'datetime-local';
      const due = dated ? '2031-01-15T10:00' : '2031-01-15';
      drafts.push({ field, value: name === 'dueAt' ? due : `${DRAFT_PREFIX}-${name}` });
    }
  }
  for (const draft of drafts) await draft.field.fill(draft.value);
  return drafts;
}

async function expectSiblings(ctx: Context): Promise<void> {
  await expect(SCENARIOS[ctx.audience].ready(ctx.page)).toHaveCount(1);
  await expect(ctx.cards).toHaveCount(0);
  expect(ctx.page.url()).toBe(ctx.url);
  for (const draft of ctx.drafts) await expect(draft.field).toHaveValue(draft.value);
}

async function expectRecovery(ctx: Context, state: 'failed' | 'pending'): Promise<void> {
  const busy = String(state === 'pending');
  await expect(ctx.recovery).toHaveCount(1);
  await expect(ctx.retry).toHaveAttribute('aria-busy', busy);
  await expect(ctx.retry).toHaveAttribute('aria-disabled', busy);
  if (state === 'pending') await expect(ctx.status).not.toHaveText(ctx.failureText);
  else await expect(ctx.status).toHaveText(ctx.failureText);
  await expectSiblings(ctx);
}

async function startRead(ctx: Context, mode: ReadSeamMode): Promise<void> {
  ctx.seam.arm(mode);
  await ctx.retry.focus();
  await expect(ctx.retry).toBeFocused();
  await ctx.page.keyboard.press('Enter');
}

async function openFailedDetail(
  page: Page,
  testInfo: TestInfo,
  audience: ReadResultAudience,
  detailPath: string,
  seam: InformationRequestReadSeam,
  expectRead: ExpectRead
): Promise<void> {
  const scenario = SCENARIOS[audience];
  const marker = audience === 'member' ? 'member-claims-table-region' : 'staff-page-ready';
  await gotoApp(page, scenario.queue(testInfo), testInfo, { marker });
  await expect(page.locator('body')).toBeVisible();
  const link = page.locator(`a[href="${detailPath}"]`).filter({ visible: true });
  await expect(link).toHaveCount(1);
  await page.evaluate(key => Reflect.set(window, key, true), NAV_MARK);
  seam.arm({ kind: 'failure', initialFailure: true });
  await link.click();
  const navigationFailed = (c: ReadSeamCounts) => c.initialNavigation === 1;
  await expectRead(seam, 'native navigation read was failed', navigationFailed, 'navigation');
  await expect(page).toHaveURL(url => url.pathname === detailPath);
  expect(await page.evaluate(key => Reflect.get(window, key) === true, NAV_MARK)).toBe(true);
  if (audience === 'member') {
    await openMemberCaseSection(page, '#member-claim-detail-progress');
    await openMemberCaseSection(page, '#member-claim-detail-messaging');
    const messaging = scenario.messaging(page);
    const refresh = messaging.locator('button:not([data-testid="send-message-button"])');
    await expect(refresh).toHaveCount(1);
    await expect(refresh).toBeEnabled();
    await expect(messaging.getByRole('status')).toHaveText('');
    await expect(messaging.getByRole('alert')).toHaveCount(0);
  }
  await expect(scenario.ready(page)).toHaveCount(1);
  await seam.finishInitial();
  const quiet = { initialNavigation: 1, backgroundInitial: 0, initialOutstanding: 0, errors: 0 };
  expect(seam.counts()).toMatchObject(quiet);
}

async function runScenario(
  page: Page,
  testInfo: TestInfo,
  audience: ReadResultAudience,
  expectRead: ExpectRead
): Promise<void> {
  test.setTimeout(READ_RECOVERY_TIMEOUT_MS);
  test.skip(testInfo.project.name !== PROJECT, 'The Albanian KS fixture owns this packet');
  expect(routes.getLocale(testInfo)).toBe('sq');
  await withInformationRequestFixture(async ({ claimId }) => {
    const pathname = SCENARIOS[audience].detail(claimId, testInfo);
    const seam = await installInformationRequestReadSeam(page, { audience, claimId, pathname });
    const draftPosts = watchPostBodies(page, DRAFT_PREFIX);
    try {
      await openFailedDetail(page, testInfo, audience, pathname, seam, expectRead);
      const recovery = visible(page, 'information-request-read-recovery');
      const region = visible(page, 'information-request-read-region');
      const workspace = visible(
        page,
        audience === 'staff' ? 'staff-claim-detail-ready' : 'member-claim-detail-page'
      );
      await expect(workspace.getByTestId('information-request-read-recovery')).toBeVisible();
      const parts = {
        recovery,
        retry: recovery.getByRole('button', { name: RETRY_NAME }),
        status: recovery.getByRole('status'),
      };
      for (const locator of Object.values(parts)) await expect(locator).toHaveCount(1);
      await expect(region).toHaveAccessibleName(sq.claims.informationRequests.title);
      const failureText = (await parts.status.innerText()).trim();
      expect(failureText).not.toBe('');
      const drafts = await fillDrafts(page, audience);
      const ctx: Context = {
        ...parts,
        page,
        audience,
        seam,
        url: page.url(),
        drafts,
        failureText,
        cards: visible(page, 'claim-information-request'),
      };
      await expectRecovery(ctx, 'failed');
      await expectRecoveryContained({ ...ctx, workspace }, testInfo);
      const before = seam.counts();
      const isHeld = (c: ReadSeamCounts) => c.awaitingRelease;
      await startRead(ctx, { kind: 'failure', hold: true });
      await expectRead(seam, 'held failed read reached the server', isHeld, 'held');
      await expectRecovery(ctx, 'pending');
      await page.keyboard.press('Enter');
      await settleFrames(page);
      expect(seam.counts().eligible).toBe(before.eligible + 1);
      await expectRecovery(ctx, 'pending');
      seam.release();
      await expectRead(seam, 'held failure was delivered', c => c.deliberateFailed === 1);
      await expectRecovery(ctx, 'failed');
      await startRead(ctx, { kind: 'passthrough', hold: true, verifyEmpty: true });
      await expectRead(seam, 'held successful read reached the server', isHeld, 'held');
      await expectRecovery(ctx, 'pending');
      seam.release();
      await expectRead(seam, 'successful read was delivered', c => c.deliberatePassed === 1);
      await expect(recovery).toHaveCount(0);
      await expect(region).toBeFocused();
      await expect(region).toHaveText(sq.claims.informationRequests.empty);
      await expectSiblings(ctx);
      seam.assertNoError();
      const done = seam.counts();
      expect(done).toMatchObject({ deliberateFailed: 1, deliberatePassed: 1, unarmed: 0 });
      expect(done).toMatchObject({ initialNavigation: 1, errors: 0, awaitingRelease: false });
      expect(draftPosts()).toBe(0);
      await testInfo.attach(`information-request-read-recovery-${audience}-counts`, {
        body: JSON.stringify(done),
        contentType: 'application/json',
      });
    } finally {
      await seam.restore();
    }
  });
}

test.describe('S7 information request read recovery', () => {
  test('member retries a failed read and keeps drafts', async ({
    authenticatedPage,
    expectRead,
  }, testInfo) => {
    await runScenario(authenticatedPage, testInfo, 'member', expectRead);
  });
  test('staff retries a failed read and keeps drafts', async ({
    staffPage,
    expectRead,
  }, testInfo) => {
    await runScenario(staffPage, testInfo, 'staff', expectRead);
  });
});
