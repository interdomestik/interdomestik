import { and, claimInformationRequestEvidence, dbAdmin, eq } from '@interdomestik/database';
import { expect, type Page } from '@playwright/test';
import sq from '../../src/messages/sq/claims.json';
import mk from '../../src/messages/mk/claims.json';
import type { DoorClaim } from '../fixtures/one-door-data.fixture';
import { uploadMemberFile } from '../utils/member-upload';
import { memberUploadHref } from '../../src/features/member/claims/upload/member-upload-href';
import { type Arta } from './arta-case.fixture';
import { artaFiles, artaPhotos } from './arta-files.fixture';
import {
  artaReply,
  expectMemberReply,
  goMemberCase,
  sendStaffMessage,
  staffCase,
} from './arta-office.fixture';
import { artaDocuments, artaRequests } from './arta-records.fixture';
import { inSequence } from './in-sequence';
import { openMemberCaseSection } from './member-case-section.fixture';
import { openStaffCaseRow } from './staff-case-disclosures';

const catalog = { sq: sq.claims, mk: mk.claims };
const dueAt = '2096-12-29T11:00';
const explanation = 'Please upload this document separately for the office to review.';
type Request = Awaited<ReturnType<typeof artaRequests>>[number];
type Upload = { request: Request; documentId: string; fileName: string };

const requestCard = (page: Page, request: Request) =>
  page
    .getByTestId('claim-information-request')
    .filter({ hasText: request.requestedInformation })
    .filter({ visible: true });
const readEvidence = (arta: Arta, request: Request) =>
  dbAdmin.query.claimInformationRequestEvidence.findMany({
    where: and(
      eq(claimInformationRequestEvidence.tenantId, arta.tenantId),
      eq(claimInformationRequestEvidence.claimId, request.claimId),
      eq(claimInformationRequestEvidence.requestId, request.id)
    ),
  });

async function createRequests(staff: Page, arta: Arta, claim: DoorClaim) {
  await openStaffCaseRow(staff.getByTestId('staff-information-request-form'));
  const form = staff.getByTestId('staff-information-request-form').filter({ visible: true });
  await inSequence(artaFiles, async ({ request }) => {
    const input = form.locator('[name="requestedInformation"]');
    await input.fill(request);
    await form.locator('[name="explanationForMember"]').fill(explanation);
    await form.locator('[name="dueAt"]').fill(dueAt);
    await form.locator('button[type="submit"]').click();
    await expect(input).toHaveValue('');
  });
  const requests = await artaRequests(claim.id, arta.tenantId);
  expect(
    requests.map(request => request.requestedInformation).sort((a, b) => a.localeCompare(b))
  ).toEqual(artaFiles.map(item => item.request).sort((a, b) => a.localeCompare(b)));
  await inSequence(requests, async request => {
    expect(request).toMatchObject({
      responsibleStaffId: arta.staffId,
      createdByStaffId: arta.staffId,
      status: 'open',
      slaPosture: 'incomplete',
      fulfilledAt: null,
    });
    expect(await readEvidence(arta, request)).toEqual([]);
  });
  return requests;
}

async function openRequest(member: Page, request: Request) {
  await openMemberCaseSection(member, `#information-request-${request.id}`);
  const card = requestCard(member, request);
  await expect(card).toBeVisible();
  return card;
}

async function uploadRequests(arta: Arta, claim: DoorClaim, requests: Request[]) {
  const member = await arta.open({ actor: 'member' });
  await goMemberCase(member, arta, claim);
  await expectMemberReply(member);
  const uploads: Upload[] = [];
  await inSequence(artaFiles, async ({ request: title, file }) => {
    const request = requests.find(item => item.requestedInformation === title);
    if (!request) throw new Error(`Missing Arta request ${title}`);
    const card = await openRequest(member, request);
    await expect(card).toContainText(explanation);
    await expect(card.locator('time')).toHaveAttribute('datetime', request.dueAt.toISOString());
    const href = memberUploadHref(claim.id, request.id);
    const link = member.locator(`a[href="/${arta.locale}${href}"]`).filter({ visible: true });
    await link.first().click();
    await expect(member).toHaveURL(url => url.searchParams.get('request') === request.id);
    await uploadMemberFile(member, file);
    const received = member.getByTestId('member-upload-received').filter({ visible: true });
    await expect(received.getByTestId('member-upload-received-at').locator('time')).toBeVisible();
    await received
      .getByRole('link', { name: catalog[arta.locale].memberCase.received.openCase })
      .click();

    const evidence = await readEvidence(arta, request);
    expect(evidence).toMatchObject([
      {
        requestId: request.id,
        submittedByMemberId: arta.id,
        submittedAt: expect.any(Date),
        acknowledgedByStaffId: null,
        acknowledgedAt: null,
      },
    ]);
    const [{ documentId }] = evidence;
    const stored = (await artaDocuments(claim.id, arta.tenantId)).find(
      row => row.id === documentId
    );
    expect(stored).toMatchObject({
      name: file.name,
      uploadedBy: arta.id,
      fileSize: file.buffer.length,
    });
    await expect(await openRequest(member, request)).toContainText(file.name);
    uploads.push({ request, documentId, fileName: file.name });
  });
  expect(new Set(uploads.map(upload => upload.documentId)).size).toBe(2);
  await member.context().close();
  return uploads;
}

async function acknowledgeUploads(staff: Page, arta: Arta, claim: DoorClaim, uploads: Upload[]) {
  const copy = catalog[arta.locale].informationRequests;
  await openStaffCaseRow(staff.getByTestId('claim-information-request'));
  await inSequence(uploads, async ({ request, fileName, documentId }) => {
    const card = requestCard(staff, request);
    await expect(card).toContainText(fileName);
    await expect(card.getByTestId('information-request-progress')).toHaveText(
      copy.progress.submitted
    );
    await expect(card.getByTestId('information-request-status')).toHaveText(copy.status.open);
    await card.getByRole('button', { name: copy.acknowledge, exact: true }).click();
    await expect(card.getByTestId('information-request-progress')).toHaveText(
      copy.progress.acknowledged
    );
    const evidence = await readEvidence(arta, request);
    expect(evidence).toMatchObject([
      { documentId, acknowledgedAt: expect.any(Date), acknowledgedByStaffId: arta.staffId },
    ]);
    expect(evidence[0].acknowledgedAt!.getTime()).toBeGreaterThanOrEqual(
      evidence[0].submittedAt.getTime()
    );
    expect(
      (await artaRequests(claim.id, arta.tenantId)).find(row => row.id === request.id)
    ).toMatchObject({
      status: 'open',
      fulfilledAt: null,
      fulfilledDocumentId: null,
    });
  });
}

async function fulfillUploads(staff: Page, arta: Arta, claim: DoorClaim, uploads: Upload[]) {
  const copy = catalog[arta.locale].informationRequests;
  await openStaffCaseRow(staff.getByTestId('claim-information-request'));
  await inSequence(uploads, async ({ request, fileName, documentId }) => {
    const card = requestCard(staff, request);
    await expect(card.getByTestId('information-request-progress')).toHaveText(
      copy.progress.acknowledged
    );
    const label = copy.reviewConfirmation.replace('{documentName}', fileName);
    await card.getByRole('checkbox', { name: label, exact: true }).check();
    await card.getByRole('button', { name: copy.fulfil, exact: true }).click();
    await expect(card.getByTestId('information-request-status')).toHaveText(copy.status.fulfilled);
    const saved = (await artaRequests(claim.id, arta.tenantId)).find(row => row.id === request.id);
    expect(saved).toMatchObject({
      status: 'fulfilled',
      fulfilledAt: expect.any(Date),
      fulfilledDocumentId: documentId,
      fulfilledByStaffId: arta.staffId,
    });
    const [evidence] = await readEvidence(arta, request);
    expect(saved!.fulfilledAt!.getTime()).toBeGreaterThanOrEqual(
      evidence.acknowledgedAt!.getTime()
    );
  });
}

export async function walkEvidenceRequests(arta: Arta, claim: DoorClaim) {
  const staff = await staffCase(arta, claim);
  await sendStaffMessage(staff, arta, claim, artaReply);
  const requests = await createRequests(staff, arta, claim);
  await staff.context().close();

  const uploads = await uploadRequests(arta, claim, requests);
  const reviewer = await staffCase(arta, claim);
  await acknowledgeUploads(reviewer, arta, claim, uploads);
  await reviewer.context().close();
  const fulfiller = await staffCase(arta, claim);
  await fulfillUploads(fulfiller, arta, claim, uploads);
  await fulfiller.context().close();

  const member = await arta.open({ actor: 'member' });
  await goMemberCase(member, arta, claim);
  const copy = catalog[arta.locale].memberCase;
  await inSequence(uploads, async ({ request, fileName }) => {
    const card = await openRequest(member, request);
    await expect(card.getByText(fileName, { exact: true })).toBeVisible();
    await expect(card.getByText(copy.request.seen, { exact: true })).toBeVisible();
    await expect(card.getByText(copy.request.closedWith, { exact: true })).toBeVisible();
    await expect(card.getByTestId('information-request-status')).toHaveText(copy.request.closed);
  });
  const documents = await artaDocuments(claim.id, arta.tenantId);
  expect(documents.map(row => row.name).sort((a, b) => a.localeCompare(b))).toEqual(
    [...artaPhotos.map(photo => photo.name), ...uploads.map(upload => upload.fileName)].sort(
      (a, b) => a.localeCompare(b)
    )
  );
  await member.context().close();
}
