import {
  and,
  claimDocuments,
  claimInformationRequestEvidence,
  claimInformationRequests,
  db,
  eq,
} from '@interdomestik/database';
import type { Page, TestInfo } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import mk from '../../src/messages/mk/claims.json';
import sq from '../../src/messages/sq/claims.json';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { chooseMemberFile, sendMemberFile, uploadMemberFile } from '../utils/member-upload';
import { gotoApp } from '../utils/navigation';
import { openMemberCaseSection } from './member-case-section.fixture';
import { countryOf, withUploadCase, type UploadCase } from './member-upload-steps.fixture';

const pdf = {
  name: 'repair-estimate.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\nsynthetic estimate\n%%EOF'),
};
const general = { ...pdf, name: 'supplementary.pdf' };
const waitingTitle = 'Photo of the chassis';

// Both scenarios share a seeded member within each country.
test.describe.configure({ mode: 'serial' });
const memberLocaleProjects = ['gate-ks-sq', 'gate-mk-mk'];

function caseScope(f: UploadCase) {
  return and(
    eq(claimInformationRequests.tenantId, f.tenantId),
    eq(claimInformationRequests.claimId, f.claimId)
  );
}

async function addWaitingRequest(f: UploadCase, staffId: string) {
  const id = randomUUID();
  await db.insert(claimInformationRequests).values({
    id,
    correlationId: randomUUID(),
    tenantId: f.tenantId,
    claimId: f.claimId,
    requestedInformation: waitingTitle,
    explanationForMember: 'A readable photo of the serial number',
    // Lead the shared member's queue ahead of other suites' dated requests.
    dueAt: new Date('1971-01-01T08:00:00.000Z'),
    responsibleStaffId: staffId,
    createdByStaffId: staffId,
    slaPosture: 'incomplete',
  });
  return id;
}

async function expectStillWaiting(page: Page, info: TestInfo, f: UploadCase, waitingId: string) {
  const locale = routes.getLocale(info);
  const copy = (locale === 'mk' ? mk : sq).claims.memberCase;
  const detail = routes.memberClaimDetail(f.claimId, info);
  const href = `${detail}/upload?request=${waitingId}`;
  const receipt = page.getByTestId('member-upload-received').filter({ visible: true });
  const stored = await db.query.claimDocuments.findFirst({
    where: and(
      eq(claimDocuments.tenantId, f.tenantId),
      eq(claimDocuments.claimId, f.claimId),
      eq(claimDocuments.name, general.name)
    ),
  });
  expect(stored?.uploadedBy).toBe(f.memberId);
  expect(
    await db.query.claimInformationRequestEvidence.findFirst({
      where: and(
        eq(claimInformationRequestEvidence.tenantId, f.tenantId),
        eq(claimInformationRequestEvidence.documentId, stored!.id)
      ),
    })
  ).toBeUndefined();
  await expect(receipt.getByTestId('member-upload-still-waiting')).toContainText(waitingTitle);
  await expect(receipt.getByTestId('member-upload-still-waiting-upload')).toHaveAttribute(
    'href',
    href
  );
  await expect(receipt.getByText(copy.received.pendingReview, { exact: true })).toHaveCount(0);
  await expect(receipt.getByText(copy.request.closedWith, { exact: true })).toHaveCount(0);
  await receipt.getByRole('link', { name: copy.received.openCase, exact: true }).click();
  const claim = page.getByTestId('member-claim-detail-page').filter({ visible: true });
  await expect(claim.getByTestId('member-claim-turn')).toHaveText(copy.phase.you);
  await expect(
    claim.getByTestId('member-case-hero').getByTestId('member-claim-upload')
  ).toHaveAttribute('href', href);
  await expect(claim.locator(`a[href="${href}"]`)).toHaveCount(2);

  const member = routes.member(info);
  await gotoApp(page, `${member}/claims?status=your-turn`, info, {
    marker: 'member-claims-table-region',
  });
  await expect(
    page.getByTestId('member-cases-next-request-upload').filter({ visible: true })
  ).toHaveAttribute('href', href);
  await gotoApp(page, `${member}/documents`, info, { marker: 'member-documents-page-ready' });
  await expect(
    page.getByTestId('member-documents-turn-upload').filter({ visible: true })
  ).toHaveAttribute('href', href);
  await expect(
    page.getByTestId(`member-documents-claim-${f.claimId}`).filter({ visible: true })
  ).toContainText(general.name);
}

test('a request arriving during a general upload still leads after storage', async ({
  authenticatedPage: page,
}, info) => {
  // Other projects reuse these seeded members and could add a competing request to the queue.
  test.skip(
    !memberLocaleProjects.includes(info.project.name),
    'The two member locale lanes own this fixture'
  );
  test.setTimeout(120_000);
  await withUploadCase(countryOf(info), async f => {
    const [initial] = await db.delete(claimInformationRequests).where(caseScope(f)).returning();
    const detail = routes.memberClaimDetail(f.claimId, info);
    await gotoApp(page, `${detail}/upload`, info, { marker: 'member-upload-page-ready' });
    await chooseMemberFile(page, general);
    const waitingId = await addWaitingRequest(f, initial.responsibleStaffId);
    await sendMemberFile(page, general.name);
    await expectStillWaiting(page, info, f, waitingId);
  });
});

test('the hero and each open request card link to the correct upload', async ({
  authenticatedPage: page,
}, info) => {
  // Run once per country because a duplicate project would add requests to the same member queue.
  test.skip(
    !memberLocaleProjects.includes(info.project.name),
    'The two member locale lanes own this fixture'
  );
  await withUploadCase(countryOf(info), async f => {
    const [initial] = await db.select().from(claimInformationRequests).where(caseScope(f));
    const earliest = await addWaitingRequest(f, initial.responsibleStaffId);
    const path = routes.memberClaimDetail(f.claimId, info);
    await gotoApp(page, path, info, { marker: 'member-claim-detail-page' });
    const detail = page.getByTestId('member-claim-detail-page').filter({ visible: true });
    const hero = detail.getByTestId('member-case-hero').getByTestId('member-claim-upload');
    await expect(hero).toHaveAttribute('href', `${path}/upload?request=${earliest}`);
    await openMemberCaseSection(page, `#information-request-${earliest}`);
    for (const [id, count] of [
      [earliest, 2],
      [f.requestId, 1],
    ] as const) {
      const href = `${path}/upload?request=${id}`;
      await expect(detail.locator(`a[href="${href}"]`)).toHaveCount(count);
      const card = detail.locator(`#information-request-${id}`);
      await card.focus();
      await page.keyboard.press('Tab');
      const upload = card.getByTestId('member-claim-upload');
      await expect(upload).toBeFocused();
      await expect(upload).toHaveAttribute('href', href);
    }
  });
});

test('a stale link to A keeps B open and the new receipt unlinked', async ({
  authenticatedPage: page,
}, info) => {
  // Run once per country so duplicate projects cannot race for the seeded member's next request.
  test.skip(
    !memberLocaleProjects.includes(info.project.name),
    'The two member locale lanes own this fixture'
  );
  test.setTimeout(120_000);
  await withUploadCase(countryOf(info), async f => {
    const detail = routes.memberClaimDetail(f.claimId, info);
    const stale = `${detail}/upload?request=${f.requestId}`;
    await gotoApp(page, stale, info, { marker: 'member-upload-page-ready' });
    await uploadMemberFile(page, pdf);
    const linked = await db.query.claimInformationRequestEvidence.findFirst({
      where: and(
        eq(claimInformationRequestEvidence.tenantId, f.tenantId),
        eq(claimInformationRequestEvidence.requestId, f.requestId)
      ),
    });
    const [request] = await db.select().from(claimInformationRequests).where(caseScope(f));
    if (!linked || !request) throw new Error('The original submitted request was not recorded');
    await db
      .update(claimInformationRequests)
      .set({
        status: 'fulfilled',
        fulfilledAt: new Date(),
        fulfilledDocumentId: linked.documentId,
        fulfilledByStaffId: request.responsibleStaffId,
      })
      .where(caseScope(f));
    const waitingId = await addWaitingRequest(f, request.responsibleStaffId);
    await gotoApp(page, stale, info, { marker: 'member-upload-page-ready' });
    await expect(
      page.getByTestId('member-upload-request-gone').filter({ visible: true })
    ).toBeVisible();
    await uploadMemberFile(page, general);
    await expectStillWaiting(page, info, f, waitingId);
  });
});
