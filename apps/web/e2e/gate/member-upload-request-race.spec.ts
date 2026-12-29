import {
  and,
  claimDocuments,
  claimInformationRequestEvidence,
  claimInformationRequests,
  claims,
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
import {
  expectCaseAddressNavigation,
  expectKeyboardPaging,
  expectUnreadNoticeOpensCases,
  visible,
} from './member-cases-server.fixture';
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
  const nextHref = `${href}&step=next`;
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
    nextHref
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
  ).toHaveAttribute('href', nextHref);
  await gotoApp(page, `${member}/documents`, info, { marker: 'member-documents-page-ready' });
  await expect(
    page.getByTestId('member-documents-turn-upload').filter({ visible: true })
  ).toHaveAttribute('href', nextHref);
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
    await expectKeyboardPaging(page, info, f);
    await expectUnreadNoticeOpensCases(page, info, f);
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
    const path = routes.memberClaims(info);
    const documents = `${routes.member(info)}/documents`;
    const requested = visible(page, 'member-cases-next-request-upload');
    const documentNext = visible(page, 'member-documents-turn-upload');
    const listRequests: string[] = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/claims') listRequests.push(request.url());
    });
    const title = 'Glass repair from the office';
    await db.update(claims).set({ title }).where(eq(claims.id, f.claimId));
    await db
      .update(claimInformationRequests)
      .set({ dueAt: new Date('1970-01-02T00:00:00Z') })
      .where(caseScope(f));
    await expectCaseAddressNavigation(page, info, title);
    await gotoApp(page, documents, info, { marker: 'member-documents-page-ready' });
    await expect(documentNext).toHaveAttribute('href', `${stale}&step=next`);
    const dock = visible(page, 'role-shell-bottom-nav');
    await dock.locator(`a[href="${path}"]`).click();
    await expect(requested).toHaveAttribute('href', `${stale}&step=next`);

    const uploadTab = await page.context().newPage();
    let waitingId: string;
    try {
      await gotoApp(uploadTab, stale, info, { marker: 'member-upload-page-ready' });
      const [requestA] = await db.select().from(claimInformationRequests).where(caseScope(f));
      waitingId = await addWaitingRequest(f, requestA.responsibleStaffId);
      await uploadMemberFile(uploadTab, pdf);

      await expect(requested).toHaveAttribute('href', `${stale}&step=next`);
      await requested.click();
      await expect(page).toHaveURL(url => url.pathname === detail && !url.search);
      const hero = visible(page, 'member-case-hero').getByTestId('member-claim-upload');
      await expect(hero).toHaveAttribute('href', `${detail}/upload?request=${waitingId}`);
      await openMemberCaseSection(page, `#information-request-${f.requestId}`);
      await page
        .locator(`#information-request-${f.requestId}`)
        .getByTestId('member-claim-upload')
        .filter({ visible: true })
        .click();
      await expect(page).toHaveURL(url => url.pathname + url.search === stale);
      await expect(visible(page, 'member-upload-page-ready')).toBeVisible();

      // Compare the Back render of both list surfaces after an upload in the other tab.
      await page.goBack();
      await page.goBack();
      await expect(page).toHaveURL(url => url.pathname === path);
      const backOnList = await requested.getAttribute('href');
      await page.goBack();
      await expect(page).toHaveURL(url => url.pathname === documents);
      const backOnDocuments = await documentNext.getAttribute('href');
      const nextHref = `${detail}/upload?request=${waitingId}&step=next`;
      expect([`${stale}&step=next`, nextHref]).toContain(backOnList);
      expect([`${stale}&step=next`, nextHref]).toContain(backOnDocuments);

      await gotoApp(page, `${path}?status=office`, info, { marker: 'member-claims-table-region' });
      for (const [filter, status] of [
        ['all', null],
        ['your-turn', 'your-turn'],
        ['all', null],
      ]) {
        const tab = visible(page, `member-case-filter-${filter}`);
        await tab.click();
        await expect(page).toHaveURL(url => url.searchParams.get('status') === status);
        await expect(tab).toHaveAttribute('aria-current', 'page');
        await expect(requested).toHaveAttribute(
          'href',
          `${detail}/upload?request=${waitingId}&step=next`
        );
      }
      expect(listRequests).toEqual([]);
    } finally {
      await uploadTab.close();
    }
    const linked = await db.query.claimInformationRequestEvidence.findFirst({
      where: and(
        eq(claimInformationRequestEvidence.tenantId, f.tenantId),
        eq(claimInformationRequestEvidence.requestId, f.requestId)
      ),
    });
    const [request] = await db
      .select()
      .from(claimInformationRequests)
      .where(and(caseScope(f), eq(claimInformationRequests.id, f.requestId)));
    if (!linked || !request) throw new Error('The original submitted request was not recorded');
    await db
      .update(claimInformationRequests)
      .set({
        status: 'fulfilled',
        fulfilledAt: new Date(),
        fulfilledDocumentId: linked.documentId,
        fulfilledByStaffId: request.responsibleStaffId,
      })
      .where(and(caseScope(f), eq(claimInformationRequests.id, f.requestId)));
    for (const requestId of [f.requestId, randomUUID()]) {
      const markedUpload = `${detail}/upload?request=${requestId}&step=next`;
      await gotoApp(page, markedUpload, info, { marker: 'member-claim-detail-page' });
      await expect(page).toHaveURL(url => url.pathname === detail && !url.search);
      await expect(visible(page, 'member-upload-page-ready')).toHaveCount(0);
      const hero = visible(page, 'member-case-hero').getByTestId('member-claim-upload');
      await expect(hero).toHaveAttribute('href', `${detail}/upload?request=${waitingId}`);
    }
    await gotoApp(page, stale, info, { marker: 'member-upload-page-ready' });
    await expect(
      page.getByTestId('member-upload-request-gone').filter({ visible: true })
    ).toBeVisible();
    await uploadMemberFile(page, general);
    await expectStillWaiting(page, info, f, waitingId);
  });
});
