import { expect, type Page } from '@playwright/test';
import { reviewPublicFacts } from '../fixtures/public-facts';
import { formatPilotDate } from '../../src/lib/utils/date';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import type { DoorClaim } from '../fixtures/one-door-data.fixture';
import { seedMkCase, type Arta } from './arta-case.fixture';
import { S3_JOURNEY_INCIDENT_DATE } from './member-staff-evidence-journey-cleanup.fixture';
import { idaTarget } from './s5-saved-draft.fixture';

const incidentDate = S3_JOURNEY_INCIDENT_DATE;
const insurer = 'Arta synthetic insurer';

async function openGuidance(page: Page, arta: Arta) {
  const response = await gotoApp(page, routes.helpNow(arta.locale), arta.info, {
    marker: 'help-now-page-ready',
  });
  expect(response?.status()).toBe(200);
  await expect(page.getByTestId('help-now-page-ready')).toHaveAttribute(
    'data-scope',
    'public-no-account'
  );
  await expect(page.locator('#help-now-scene-title')).toBeVisible();
  await expect(page.getByTestId('help-now-checklist-0')).toBeVisible();
  await expect(page.getByTestId('help-now-generate-pack')).toHaveCount(
    arta.locale === 'mk' ? 1 : 0
  );
}

async function leaveWithoutCase(arta: Arta) {
  const visitor = await arta.open();
  const appPosts: string[] = [];
  const origin = new URL(String(arta.info.project.use.baseURL)).origin;
  visitor.on('request', request => {
    const url = new URL(request.url());
    if (url.origin === origin && request.method() === 'POST') appPosts.push(url.pathname);
  });
  await openGuidance(visitor, arta);
  const session = await visitor.request.get(origin + '/api/auth/get-session');
  expect(session.status()).toBe(200);
  expect(await session.json()).toBeNull();
  await visitor.context().close();
  expect(appPosts, 'reading and leaving invokes no app writer').toEqual([]);
  expect(await arta.readDrafts()).toEqual([]);
  expect(await arta.readCases()).toEqual([]);
}

async function reopenReceipt(arta: Arta, path: string) {
  const neutral = idaTarget(arta.info);
  const member = await arta.open({ info: neutral, actor: 'member' });
  await gotoApp(member, path, neutral, { marker: 'new-claim-page-ready' });
  const intake = member.getByTestId('claim-draft-intake').filter({ visible: true });
  return { member, intake, receipt: intake.getByTestId('claim-created-success') };
}

async function submitKsDraft(arta: Arta, path: string) {
  const { member, intake, receipt } = await reopenReceipt(arta, path);
  const preview = intake.locator('dl');
  for (const value of [arta.summary, insurer, formatPilotDate(incidentDate, arta.locale, '')]) {
    await expect(preview).toContainText(value);
  }
  expect(await arta.readCases()).toEqual([]);
  const submit = intake.getByTestId('claim-draft-submit');
  await expect(submit).toBeEnabled();
  await submit.dblclick();
  await expect(receipt).toBeVisible();
  await expect(submit).toHaveCount(0);
  const cases = await arta.readCases();
  expect(cases).toHaveLength(1);
  const [claim] = cases;
  expect(claim.id).toMatch(/^fsd_[a-f0-9]{64}$/u);
  expect(claim.claimNumber).toMatch(/^CLM-/u);
  await expect(receipt).toHaveAttribute('data-claim-number', claim.claimNumber!);
  await expect(receipt.getByRole('link')).toHaveAttribute(
    'href',
    routes.memberClaimDetail(claim.id, arta.locale)
  );
  await member.context().close();

  const reopened = await reopenReceipt(arta, path);
  await expect(reopened.receipt).toHaveAttribute('data-claim-number', claim.claimNumber!);
  await expect(reopened.intake.getByTestId('claim-draft-submit')).toHaveCount(0);
  expect((await arta.readCases()).map(row => row.id)).toEqual([claim.id]);
  await reopened.member.context().close();
  return claim;
}

async function saveKsOrganizer(arta: Arta) {
  // The country Help Now link opens the organizer. Account drafts are owned by the neutral door.
  const neutral = idaTarget(arta.info);
  const member = await arta.open({ info: neutral, actor: 'member' });
  await gotoApp(member, routes.freeStart(arta.locale), neutral, {
    marker: 'free-start-intake-shell',
  });
  const organizer = member.getByTestId('premium-free-start-organizer');
  await organizer.getByTestId('free-start-category-vehicle').click();
  await reviewPublicFacts(organizer, {
    summary: arta.summary,
    counterparty: insurer,
    date: incidentDate,
    issue: 'collision',
    outcome: 'repair',
  });
  await organizer.getByTestId('free-start-save-open').click();
  await expect(organizer.getByTestId('free-start-save-status')).toHaveAttribute(
    'data-state',
    'saved'
  );
  const drafts = await arta.readDrafts();
  expect(drafts).toHaveLength(1);
  const [draft] = drafts;
  expect(draft).toMatchObject({
    ownerUserId: arta.id,
    summary: arta.summary,
    counterparty: insurer,
    resumeStep: 'preview',
  });
  expect(await arta.readCases()).toEqual([]);
  const next = organizer.getByTestId('saved-draft-continue');
  const path = `${routes.memberNewClaim(arta.locale)}?mode=drafts#draft=${draft.id}`;
  await expect(next).toHaveAttribute('href', path);
  await member.context().close();
  return submitKsDraft(arta, path);
}

async function walkMkEntry(arta: Arta, member: Page) {
  await gotoApp(member, routes.memberNewClaim(arta.locale), arta.info, {
    marker: 'new-claim-page-ready',
  });
  const intake = member.getByTestId('claim-draft-intake').filter({ visible: true });
  await intake.getByTestId('claim-draft-category-vehicle').click();
  await intake.getByTestId('claim-draft-category-continue').click();
  const panel = intake.getByTestId('claim-draft-main-panel');
  await panel.locator('select:has(option[value="collision"])').selectOption('collision');
  await panel.locator('input[type="date"]').fill(incidentDate);
  await panel.locator('input[type="text"]').fill(insurer);
  await panel.locator('select:has(option[value="repair"])').selectOption('repair');
  await panel.locator('textarea').fill(arta.summary);
  await panel.locator('button').last().click();
  await expect(intake.getByTestId('claim-draft-dormant-preview')).toBeVisible();
  await expect(intake.getByTestId('claim-draft-submit-disabled')).toBeDisabled();
  await expect(intake.getByTestId('claim-created-success')).toHaveCount(0);
  expect(await arta.readCases()).toEqual([]);
  expect(await arta.readDrafts()).toEqual([]);
  const claim = await seedMkCase(arta);
  await gotoApp(member, routes.memberClaims(arta.locale), arta.info, { marker: 'page-ready' });
  const link = member
    .locator(`a[href="${routes.memberClaimDetail(claim.id, arta.locale)}"]`)
    .first();
  await expect(link).toBeVisible();
  await link.click();
  await expect(
    member.getByTestId('member-claim-detail-page').filter({ visible: true })
  ).toBeVisible();
  return claim;
}

export async function walkHelpNow(arta: Arta) {
  await leaveWithoutCase(arta);
  const member = await arta.open({ actor: 'member' });
  await openGuidance(member, arta);
  await member.getByTestId('help-now-continue').click();
  await expect(member).toHaveURL(url => url.hash === '#free-start-intake');
  await expect(member.getByTestId('premium-free-start-organizer')).toBeVisible();
  if (arta.locale === 'mk') return walkMkEntry(arta, member);
  await member.context().close();
  return saveKsOrganizer(arta);
}
