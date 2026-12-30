import { claimCorrespondence, db, eq } from '@interdomestik/database';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from '../fixtures/auth.fixture';
import { getProjectUrlInfo } from '../fixtures/auth.project';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import {
  caseCopy,
  currentUtc,
  entryPanel,
  openRegister,
  prepareCorrection,
  prepareDispatch,
  proofCopy,
  recordBases,
  revokeFixtureRepresentation,
  watchMissingMessages,
  withProofCase,
  type Copy,
  type Sample,
} from './claim-recipient-proof.fixture';
import type { DoorClaim } from '../fixtures/one-door-data.fixture';
import { refreshMountedRegister, withLostWriteAnswer } from './claim-recipient-proof-network';
import { isKsGateProject, isMkGateProject } from './gate-project-identity';
import { requireSeededHost } from './nine-role-actor';
import { isLocalOfficeHttpUrl, requireOfficeDatabase } from './office-mk-document.fixture';
import { waitForTestSignal } from './signal-wait.fixture';

async function loseDispatchAnswer(
  page: Page,
  form: Locator,
  copy: Copy,
  claim: DoorClaim,
  info: TestInfo
) {
  const select = form.getByLabel(copy.authorities.kinds.power_of_attorney);
  const authorityId = await select.inputValue();
  await withLostWriteAnswer(page, 'recipientProof', async (payloads, lostAnswer) => {
    const submit = form.getByRole('button', { name: copy.entry.record });
    await submit.click();
    await waitForTestSignal(info, 'Save the dispatch and drop its answer', lostAnswer);
    await expect(form.getByRole('alert')).toHaveText(copy.feedback.failed);
    await revokeFixtureRepresentation(claim, authorityId);
    await refreshMountedRegister(page);
    await expect(select.locator('option')).toHaveCount(1);
    await expect(select).toBeDisabled();
    await expect(submit).toHaveCount(0);
    await form.getByRole('button', { name: copy.feedback.retry }).click();
    await expect(form.getByText(copy.feedback.saved, { exact: true })).toBeVisible();
    expect(payloads).toHaveLength(2);
    expect(payloads[1]).toBe(payloads[0]);
  });
}

async function loseCorrectionAnswer(
  page: Page,
  panel: Locator,
  copy: Copy,
  sample: Sample,
  info: TestInfo
) {
  const editor = await prepareCorrection(panel, copy, sample);
  await withLostWriteAnswer(page, 'correctsId', async (payloads, lostAnswer) => {
    await editor.getByRole('button', { name: copy.proof.saveObservation }).click();
    await waitForTestSignal(info, 'Save the correction and drop its answer', lostAnswer);
    await expect(panel.getByRole('alert')).toHaveText(copy.feedback.failed);
    await expect(panel.getByTestId('recipient-proof-state')).toHaveAttribute('data-state', 'sent');
    await expect(panel.getByText(sample.correction)).toBeVisible();
    await expect(panel.getByText(sample.receipt)).toBeVisible();
    await expect(editor).toHaveCount(0);
    expect(payloads).toHaveLength(1);
  });
}

async function recordObservation(page: Page, panel: Locator, copy: Copy, sample: Sample) {
  await panel.getByRole('button', { name: copy.proof.addObservation }).click();
  const form = panel.getByRole('form');
  await expect(form.getByRole('heading', { name: copy.proof.title })).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  const [fieldsetWidth, dateWidth, kindWidth] = await Promise.all(
    [
      form.locator('fieldset'),
      form.getByLabel(copy.proof.eventAt),
      form.getByLabel(copy.proof.observationKind),
    ].map(async field => (await field.boundingBox())?.width ?? 0)
  );
  expect(fieldsetWidth).toBeGreaterThan(0);
  expect(dateWidth).toBeGreaterThanOrEqual(fieldsetWidth - 1);
  expect(kindWidth).toBeCloseTo(dateWidth, 0);
  await page.setViewportSize({ width: 390, height: 900 });
  await form.getByLabel(copy.proof.eventAt).fill(currentUtc());
  await form.getByLabel(copy.proof.receiptReference).fill(sample.receipt);
  await form.getByLabel(copy.proof.attestation).fill(sample.note);
  await form.getByRole('button', { name: copy.proof.saveObservation }).click();
  await expect(panel.getByTestId('recipient-proof-state')).toHaveAttribute(
    'data-state',
    'delivered'
  );
}

async function expectFitted(page: Page, panel: Locator, width: number, height = 900) {
  await page.setViewportSize({ width, height });
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  // Same limit as before; a page that scrolls sideways names the elements that stick out. The header
  // still moves for a moment after a change of width or text size, so the settled page is judged.
  const sticksOut = () =>
    page.evaluate(() => {
      const scrollWidth = document.documentElement.scrollWidth;
      if (scrollWidth <= innerWidth + 1) return [];
      const wide = Array.from(document.querySelectorAll('body *')).flatMap(node => {
        const { right, width } = node.getBoundingClientRect();
        if (!width || right <= innerWidth + 1) return [];
        const name = node.getAttribute('data-testid') ?? node.getAttribute('class') ?? '';
        const words = node.textContent?.trim().slice(0, 40) ?? '';
        return [`${node.tagName} ${Math.round(right)} ${name.slice(0, 60)} | ${words}`];
      });
      return [`page ${scrollWidth} > ${innerWidth}`, ...wide.slice(-12)];
    });
  await expect.poll(sticksOut, { timeout: 5_000 }).toEqual([]);
}

async function expectTextZoomFits(page: Page, panel: Locator) {
  await page.setViewportSize({ width: 320, height: 800 });
  const original = await page.evaluate(() => {
    const root = document.documentElement;
    const previous = root.style.fontSize;
    root.style.fontSize = 2 * Number.parseFloat(getComputedStyle(root).fontSize) + 'px';
    return previous;
  });
  try {
    // A short and a tall phone, before and after the panel's end is scrolled into view.
    for (const height of [800, 900]) {
      await page.evaluate(() => scrollTo(0, 0));
      await expectFitted(page, panel, 320, height);
      await panel.evaluate(node => node.scrollIntoView({ block: 'end' }));
      await expectFitted(page, panel, 320, height);
    }
  } finally {
    await page.evaluate(size => {
      document.documentElement.style.fontSize = size;
    }, original);
  }
}

test('assigned staff record and reconcile the dispatch, delivery and correction', async ({
  staffPage,
  authenticatedPage,
  branchManagerPage,
}, info) => {
  requireSeededHost(info, name => isKsGateProject(name) || isMkGateProject(name), 120_000);
  const { origin } = getProjectUrlInfo(info, null);
  info.skip(!isLocalOfficeHttpUrl(origin), 'Synthetic dispatch requires the local office DB');
  requireOfficeDatabase(origin);
  const locale = isMkGateProject(info.project.name) ? 'mk' : 'sq';
  const copy = proofCopy[locale];
  const sample = caseCopy[locale];
  const missing = [staffPage, authenticatedPage, branchManagerPage].map(watchMissingMessages);
  // A unique case per attempt; see withProofCase for what stays behind.
  await withProofCase(locale, sample, async claim => {
    await openRegister(staffPage, claim, info);
    await staffPage.setViewportSize({ width: 390, height: 900 });
    await recordBases(staffPage, copy, locale, sample);
    // The legal bases stay open above the proof: they may not push the page sideways either.
    await expectTextZoomFits(
      staffPage,
      staffPage.getByRole('region', { name: copy.authorities.title })
    );
    await staffPage.setViewportSize({ width: 390, height: 900 });
    const form = await prepareDispatch(staffPage, copy, sample);
    await loseDispatchAnswer(staffPage, form, copy, claim, info);
    const panel = entryPanel(staffPage, sample.party);
    await expect(panel.getByTestId('recipient-proof-state')).toHaveAttribute('data-state', 'sent');
    await expect(panel.getByRole('heading', { level: 4, name: copy.proof.title })).toBeFocused();
    await expect(panel).toContainText(sample.destination);
    await expect(panel).toContainText(sample.source);
    await expect(panel.getByText(sample.file, { exact: true })).toBeVisible();
    await expect(
      panel.getByText(copy.proof.uploadedAt.split('{date}')[0], { exact: false })
    ).toBeVisible();
    await expectTextZoomFits(staffPage, panel);
    await expectFitted(staffPage, panel, 390);
    await recordObservation(staffPage, panel, copy, sample);
    await expectFitted(staffPage, panel, 1440);
    await loseCorrectionAnswer(staffPage, panel, copy, sample, info);

    await openRegister(staffPage, claim, info);
    const row = staffPage
      .getByTestId('staff-correspondence-entry')
      .filter({ hasText: sample.party });
    await expect(row).toHaveCount(1);
    await row.getByRole('button', { name: copy.proof.title }).click();
    await expect(panel.getByText(sample.correction)).toBeVisible();
    await expect(panel.getByText(sample.receipt)).toBeVisible();
    await expectFitted(staffPage, panel, 1440);
    expect(
      await db.select().from(claimCorrespondence).where(eq(claimCorrespondence.claimId, claim.id))
    ).toHaveLength(1);

    await gotoApp(authenticatedPage, routes.memberClaimDetail(claim.id, info), info, {
      marker: 'member-claim-detail-page',
    });
    await gotoApp(branchManagerPage, routes.staffClaimDetail(claim.id, info), info, {
      marker: 'staff-claim-detail-ready',
    });
    // Next keeps an earlier copy of the page hidden in the document; read the visible summary.
    const summary = branchManagerPage
      .getByRole('region', { name: copy.summary.title, includeHidden: true })
      .filter({ visible: true });
    await expect(summary.getByText(copy.summary.total.replace('{total}', '1'))).toBeVisible();
    await expect(summary.locator('time')).toHaveCount(1);
    await Promise.all(
      [authenticatedPage, branchManagerPage].map(async page => {
        await expect(page.getByTestId('recipient-proof')).toHaveCount(0);
        await expect(page.getByText(sample.destination, { exact: true })).toHaveCount(0);
        await expect(page.getByText(sample.receipt, { exact: true })).toHaveCount(0);
      })
    );
  });
  expect(missing.flat()).toEqual([]);
});
