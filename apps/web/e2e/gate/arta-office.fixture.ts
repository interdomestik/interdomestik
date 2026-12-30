import { expect, type Page, type TestInfo } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import mk from '../../src/messages/mk/agent-claims.json';
import sq from '../../src/messages/sq/agent-claims.json';
import type { DoorClaim } from '../fixtures/one-door-data.fixture';
import { routes } from '../routes';
import { uploadMemberFile } from '../utils/member-upload';
import { gotoApp } from '../utils/navigation';
import { artaActors, type Arta } from './arta-case.fixture';
import { artaPhotos } from './arta-files.fixture';
import {
  artaCommercialState,
  artaDocuments,
  artaMessages,
  artaRequests,
} from './arta-records.fixture';
import { inSequence } from './in-sequence';
import { openMemberCaseSection } from './member-case-section.fixture';
import { switchLocale } from './member-locale.fixture';
import { isLocalOfficeHttpUrl } from './office-mk-document.fixture';
import { openStaffCaseRow } from './staff-case-disclosures';

const officeClaims = { sq: sq['agent-claims'].claims, mk: mk['agent-claims'].claims };
const privateNote =
  'Observed: the bumper and lamp are damaged. Disputed: responsibility for the impact. Missing: whether the insurer included the lamp in photo 3.';
export const artaReply =
  'I reviewed the three photos. Please upload the insurer assessment and the repair estimate separately.';
const comparisonMessage =
  'Insurer assessment: 600 + 8 x 50 = 1,000. Repair estimate: 600 + 12 x 50 = 1,200. The difference of 200 is four hours of work. Please clarify whether the lamp in photo 3 is included.';

const visible = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

export async function goMemberCase(page: Page, arta: Arta, claim: DoorClaim) {
  await gotoApp(page, routes.memberClaimDetail(claim.id, arta.locale), arta.info, {
    marker: 'member-claim-detail-page',
  });
}

export async function staffCase(arta: Arta, claim: DoorClaim) {
  const page = await arta.open({ actor: artaActors(arta).staff });
  await gotoApp(page, routes.staffClaimDetail(claim.id, arta.info), arta.info, {
    marker: 'staff-claim-detail-ready',
  });
  await expect(visible(page, 'staff-claim-workspace-reference')).toContainText(claim.claimNumber!);
  return page;
}

async function assign(arta: Arta, claim: DoorClaim) {
  expect(claim.staffId).toBeNull();
  const staff = await staffCase(arta, claim);
  await openStaffCaseRow(staff.getByTestId('staff-assignment-select'));
  const select = visible(staff, 'staff-assignment-select');
  const assignButton = visible(staff, 'staff-assign-claim-button');
  await expect(async () => {
    await select.selectOption(arta.staffId);
    await expect(assignButton).toBeEnabled({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await assignButton.click();
  // The office reads its own assignment as "assigned to you"; the stored assignee is checked below.
  const mine = officeClaims[arta.locale].staff_actions.assignment.assigned_to_you;
  await expect(visible(staff, 'staff-assignment-current')).toHaveText(mine);
  await staff.context().close();

  const reopened = await staffCase(arta, claim);
  await openStaffCaseRow(reopened.getByTestId('staff-assignment-select'));
  await expect(visible(reopened, 'staff-assignment-current')).toHaveText(mine);
  const next = visible(reopened, 'staff-case-next-action').getByRole('link');
  await expect(next).toBeVisible();
  await expect(next).toHaveAttribute('href', /^#(?!staff-case-assignment$).+/u);
  expect(await arta.readCases()).toMatchObject([
    { id: claim.id, staffId: arta.staffId, assignedById: arta.staffId },
  ]);
  return reopened;
}

export async function staffMessagePanel(page: Page) {
  const target = page.getByTestId('staff-claim-detail-messaging').getByTestId('messaging-panel');
  await openStaffCaseRow(target);
  return target.filter({ visible: true });
}

/** The office has two composers: the public one inside the panel, the internal note beside it. */
async function staffComposer(page: Page, internal: boolean) {
  if (!internal) {
    const panel = await staffMessagePanel(page);
    await expect(panel.getByTestId('internal-note-toggle')).toHaveCount(0);
    await expect(panel.getByTestId('messaging-public-audience')).toBeVisible();
    return panel;
  }
  const messaging = page.getByTestId('staff-claim-detail-messaging');
  const toggle = messaging.getByTestId('internal-note-toggle');
  await openStaffCaseRow(toggle);
  const composer = messaging
    .locator('form')
    .filter({ has: page.getByTestId('internal-note-toggle') })
    .filter({ visible: true });
  await composer.getByTestId('internal-note-toggle').check();
  return composer;
}

export async function memberMessagePanel(page: Page) {
  await openMemberCaseSection(page, '[data-testid="member-claim-detail-messaging"]');
  return visible(page, 'member-claim-detail-messaging').getByTestId('messaging-panel');
}

export async function sendStaffMessage(
  page: Page,
  arta: Arta,
  claim: DoorClaim,
  content: string,
  internal = false
) {
  const composer = await staffComposer(page, internal);
  const input = composer.getByTestId('message-input');
  await input.fill(content);
  await composer.getByTestId('send-message-button').click();
  await expect(input).toHaveValue('');
  const persisted = (await artaMessages(claim.id, arta.tenantId)).filter(
    row => row.content === content
  );
  expect(persisted).toMatchObject([{ senderId: arta.staffId, isInternal: internal }]);
  return persisted[0];
}

async function openPhotos(staff: Page, arta: Arta, claim: DoorClaim) {
  const documents = await artaDocuments(claim.id, arta.tenantId);
  expect(documents).toHaveLength(artaPhotos.length);
  await openStaffCaseRow(staff.getByTestId('staff-claim-documents'));
  const list = visible(staff, 'staff-claim-documents');
  await inSequence(artaPhotos, async photo => {
    const row = documents.find(document => document.name === photo.name);
    if (!row) throw new Error(`Missing uploaded photo ${photo.name}`);
    const link = list
      .getByTestId('ops-document-row')
      .filter({ hasText: photo.name })
      .getByRole('link');
    await expect(link).toHaveAttribute('href', `/api/documents/${row.id}/download`);
    const [download] = await Promise.all([staff.waitForEvent('download'), link.click()]);
    expect(download.suggestedFilename()).toBe(photo.name);
    const path = await download.path();
    const expected = arta.realStorage
      ? photo.buffer
      : Buffer.from('deterministic-e2e-storage-object');
    expect(await readFile(path)).toEqual(expected);
  });
}

export async function assignAndReviewPhotos(arta: Arta, claim: DoorClaim) {
  const staff = await assign(arta, claim);
  const member = await arta.open({ actor: 'member' });
  await inSequence(artaPhotos, async photo => {
    await goMemberCase(member, arta, claim);
    const evidence = '#member-claim-detail-evidence';
    await openMemberCaseSection(member, evidence);
    // The evidence row offers the same upload address twice while it is empty; either one serves.
    await member.locator(evidence).locator('a[href$="/upload"]').first().click();
    await uploadMemberFile(member, photo);
  });
  await member.context().close();
  await gotoApp(staff, routes.staffClaimDetail(claim.id, arta.info), arta.info, {
    marker: 'staff-claim-detail-ready',
  });
  await openPhotos(staff, arta, claim);
  await sendStaffMessage(staff, arta, claim, privateNote, true);
  await staff.context().close();
  const reopened = await staffCase(arta, claim);
  await expect(await staffMessagePanel(reopened)).toContainText(privateNote);
  await reopened.context().close();
}

export async function expectMemberReply(page: Page) {
  const panel = await memberMessagePanel(page);
  await expect(panel).toContainText(artaReply);
  await expect(page.locator('body')).not.toContainText(privateNote);
  expect(await page.content()).not.toContain(privateNote);
  await expect(panel.getByTestId('internal-note-toggle')).toHaveCount(0);
}

function foreignProject(arta: Arta): TestInfo {
  const name = arta.locale === 'sq' ? 'gate-mk-mk' : 'gate-ks-sq';
  const project = arta.info.config.projects.find(candidate => candidate.name === name);
  if (!project || !isLocalOfficeHttpUrl(String(project.use.baseURL))) {
    throw new Error('Arta needs the other loopback tenant project');
  }
  return { ...arta.info, project };
}

async function expectDenied(arta: Arta, claim: DoorClaim) {
  const { other, foreign } = artaActors(arta);
  const cross = foreignProject(arta);
  const cases = [
    { actor: other, info: arta.info, path: routes.memberClaimDetail(claim.id, arta.locale) },
    { actor: foreign, info: cross, path: routes.staffClaimDetail(claim.id, cross) },
  ];
  await inSequence(cases, async ({ actor, info, path }) => {
    const page = await arta.open({ actor, info });
    await gotoApp(page, path, info, { marker: 'not-found-page' });
    await expect(page.getByTestId('member-claim-detail-page')).toHaveCount(0);
    await expect(page.getByTestId('staff-claim-detail-ready')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(claim.claimNumber!);
    await expect(page.locator('body')).not.toContainText(comparisonMessage);
    await page.context().close();
  });
}

export async function finishMessageWalk(arta: Arta, claim: DoorClaim) {
  const before = await artaCommercialState(arta, claim.id);
  expect(before).toMatchObject({
    caseLifecycleState: 'submitted',
    recoveryLifecycleState: 'not_started',
    claimAmount: null,
    sales: [],
    payments: [],
  });
  const staff = await staffCase(arta, claim);
  const message = await sendStaffMessage(staff, arta, claim, comparisonMessage);
  expect(message.readAt).toBeNull();
  await staff.context().close();

  const member = await arta.open({ actor: 'member' });
  await goMemberCase(member, arta, claim);
  const panel = await memberMessagePanel(member);
  await expect(panel).toContainText(comparisonMessage);
  const readMessage = async () =>
    (await artaMessages(claim.id, arta.tenantId)).find(row => row.id === message.id);
  await expect.poll(async () => (await readMessage())?.readAt).toBeInstanceOf(Date);
  const readAt = (await readMessage())?.readAt;
  const language =
    arta.locale === 'sq'
      ? { label: 'Gjuha', option: 'Македонски', locale: 'mk' }
      : { label: 'Јазик', option: 'Shqip', locale: 'sq' };
  const path = routes.memberClaimDetail(claim.id, language.locale);
  const requestIds = (await artaRequests(claim.id, arta.tenantId))
    .map(row => row.id)
    .sort((a, b) => a.localeCompare(b));
  expect(requestIds).toHaveLength(2);
  await switchLocale(member, language.label, language.option, path);
  await expect(await memberMessagePanel(member)).toContainText(comparisonMessage);
  await member.reload();
  await expect(member).toHaveURL(url => url.pathname === path);
  await expect(await memberMessagePanel(member)).toContainText(comparisonMessage);
  expect((await readMessage())?.readAt).toEqual(readAt);

  await expectDenied(arta, claim);
  expect((await arta.readCases()).map(row => row.id)).toEqual([claim.id]);
  expect(
    (await artaRequests(claim.id, arta.tenantId))
      .map(row => row.id)
      .sort((a, b) => a.localeCompare(b))
  ).toEqual(requestIds);
  expect(
    (await artaMessages(claim.id, arta.tenantId))
      .map(row => row.content)
      .sort((a, b) => a.localeCompare(b))
  ).toEqual([privateNote, artaReply, comparisonMessage].sort((a, b) => a.localeCompare(b)));
  expect(await artaCommercialState(arta, claim.id)).toEqual(before);
}
