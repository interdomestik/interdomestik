import { openMemberCaseSection, visibleMemberCaseWords } from './member-case-section.fixture';
import {
  aiRuns,
  and,
  claimDocumentAiExtractionConsents,
  claimDocuments,
  claimInformationRequestEvidence,
  claimInformationRequests,
  db,
  documentExtractions,
  eq,
  sql,
} from '@interdomestik/database';
import type { Page, Route } from '@playwright/test';

import { formatPilotDateTime } from '../../src/lib/utils/date';
import mk from '../../src/messages/mk/claims.json';
import mkDashboard from '../../src/messages/mk/dashboard.json';
import sq from '../../src/messages/sq/claims.json';
import sqDashboard from '../../src/messages/sq/dashboard.json';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import {
  chooseMemberFile,
  expectMemberFileReceived,
  sendMemberFile,
  uploadStep,
} from '../utils/member-upload';
import { gotoApp } from '../utils/navigation';
import { dropWriteAnswer } from './held-answer.fixture';
import { countryOf, withUploadCase, type UploadCase } from './member-upload-steps.fixture';

const estimate = {
  name: 'estimate.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\nsynthetic estimate\n%%EOF'),
};
const stored = (fixture: UploadCase) =>
  db
    .select()
    .from(claimDocuments)
    .where(
      and(
        eq(claimDocuments.tenantId, fixture.tenantId),
        eq(claimDocuments.claimId, fixture.claimId)
      )
    );
const seen = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

/** The confirmation is the only server action that carries the signed upload intent back. */
const isConfirmation = (route: Route) =>
  route.request().method() === 'POST' &&
  Boolean(route.request().headers()['next-action']) &&
  Boolean(route.request().postData()?.includes('"uploadIntentToken"'));

test.describe('Member sends a document', () => {
  test('answers the office request in two steps and reads the stored confirmation', async ({
    authenticatedPage: page,
  }, info) => {
    test.setTimeout(120_000);
    const locale = routes.getLocale(info);
    const copy = (locale === 'mk' ? mk : sq).claims.memberCase;
    const viewProgress = (locale === 'mk' ? mkDashboard : sqDashboard).dashboard.portal.home
      .view_progress;
    await withUploadCase(countryOf(info), async fixture => {
      await page.setViewportSize({ width: 390, height: 844 });
      await gotoApp(page, routes.memberClaimDetail(fixture.claimId, info), info, {
        marker: 'member-claim-detail-page',
      });
      const detail = seen(page, 'member-claim-detail-page');
      await expect(detail.locator('details[open]')).toHaveCount(0);
      expect(await visibleMemberCaseWords(detail)).toBeLessThanOrEqual(70);
      // Who acts now, with the date that the office stored.
      await expect(seen(page, 'member-claim-turn')).toHaveText(copy.phase.you);
      const history = detail
        .locator('details')
        .filter({ has: page.getByTestId('member-claim-reference') });
      await expect(detail.getByTestId('member-claim-reference')).toBeHidden();
      await history.locator('summary').click();
      await expect(seen(page, 'member-claim-reference')).toHaveText(fixture.claimNumber);
      await history.locator('summary').click();
      await expect(seen(page, 'member-case-turn-what')).toContainText('Repair estimate');
      const deadline = seen(page, 'member-case-turn-until').locator('time');
      await expect(deadline).toHaveAttribute('datetime', fixture.dueAt.toISOString());
      await expect(deadline).toHaveText(formatPilotDateTime(fixture.dueAt, locale, ''));

      const requestCard = detail.locator(`#information-request-${fixture.requestId}`);
      const uploadHref = `${routes.memberClaimDetail(fixture.claimId, locale)}/upload?request=${fixture.requestId}`;
      const hero = detail.getByTestId('member-case-hero');
      const heroUpload = hero.getByRole('link', { name: copy.case.addDocument });
      const cardUpload = requestCard.getByRole('link', { name: copy.case.addDocument });
      await expect(heroUpload).toHaveAttribute('href', uploadHref);
      await expect(detail.locator(`a[href="${uploadHref}"]`)).toHaveCount(2);
      await openMemberCaseSection(page, `#information-request-${fixture.requestId}`);
      await requestCard.focus();
      await expect(requestCard).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(cardUpload).toBeFocused();
      await expect(cardUpload).toHaveAttribute('href', uploadHref);
      await heroUpload.click();
      await expect(page).toHaveURL(url => url.searchParams.get('request') === fixture.requestId);
      await chooseMemberFile(page, estimate);
      expect(await stored(fixture)).toEqual([]);

      // Two presses in one task: the second one must not send again.
      await uploadStep(page, 'check')
        .getByTestId('member-upload-send')
        .evaluate((button: HTMLButtonElement) => {
          button.click();
          button.click();
        });
      await expectMemberFileReceived(page, estimate.name);
      const [document, ...others] = await stored(fixture);
      expect(others).toEqual([]);
      await expect(seen(page, 'member-upload-confirmed-facts')).toContainText(
        copy.received.pendingReview
      );
      // No AI reading in the pilot: no consent is recorded and no extraction starts.
      for (const [table, column] of [
        [claimDocumentAiExtractionConsents, claimDocumentAiExtractionConsents.documentId],
        [aiRuns, aiRuns.documentId],
        [documentExtractions, documentExtractions.documentId],
      ] as const)
        expect(await db.select().from(table).where(eq(column, document.id))).toEqual([]);
      await expect(seen(page, 'member-upload-reference')).toHaveText(fixture.claimNumber);
      const at = seen(page, 'member-upload-received-at').locator('time');
      await expect(at).toHaveAttribute('datetime', document.createdAt!.toISOString());

      // The confirmation is read from the server, so it stays after a reload.
      await page.reload();
      await expectMemberFileReceived(page, estimate.name);
      await seen(page, 'member-upload-received')
        .getByRole('link', { name: copy.received.openCase })
        .click();
      await expect(seen(page, 'member-claim-turn')).toHaveText(copy.phase.office);
      await expect(hero.locator('time')).toHaveCount(0);
      await expect(hero.getByText(copy.phase.noAction)).toBeVisible();
      await expect(hero.getByRole('link')).toHaveCount(1);
      await expect(hero.getByRole('link', { name: viewProgress, exact: true })).toHaveAttribute(
        'href',
        '#member-claim-detail-progress'
      );
      await openMemberCaseSection(page, '#member-claim-detail-progress');
      await expect(seen(page, 'member-case-turn-until')).toHaveText(copy.request.officeHours);
      const uploadLinks = detail.locator('a[href="' + uploadHref + '"]');
      await expect(uploadLinks).toHaveCount(1);
      await expect(detail.locator('a[href$="/upload"]')).toHaveCount(0);
      await expect(uploadLinks).toBeHidden();
      await openMemberCaseSection(page, `#information-request-${fixture.requestId}`);
      await expect(
        requestCard.getByRole('link', { name: copy.request.addAnother })
      ).toHaveAttribute('href', uploadHref);
    });
  });

  test('keeps the document through a break and saves it once after a lost answer', async ({
    authenticatedPage: page,
  }, info) => {
    test.setTimeout(120_000);
    await withUploadCase(countryOf(info), async fixture => {
      const detail = routes.memberClaimDetail(fixture.claimId, info);
      const path = `${detail}/upload?request=${fixture.requestId}`;
      await gotoApp(page, path, info, { marker: 'member-upload-page-ready' });
      await chooseMemberFile(page, estimate);

      // 1. The connection is gone before anything leaves the device.
      await page.context().setOffline(true);
      await uploadStep(page, 'check').getByTestId('member-upload-send').click();
      await expect(seen(page, 'member-upload-notSent')).toBeVisible();
      await expect(seen(page, 'member-upload-facts')).toContainText(estimate.name);
      expect(await stored(fixture)).toEqual([]);
      await page.context().setOffline(false);

      // 2. The server saves the document, but its answer never arrives.
      let lost = 0;
      await dropWriteAnswer(page, info, 'Save the document and drop its answer', {
        matches: route => {
          if (!isConfirmation(route)) return false;
          lost += 1;
          return true;
        },
        submit: () => uploadStep(page, 'check').getByTestId('member-upload-send').click(),
        expectMessage: () => expect(seen(page, 'member-upload-unknown')).toBeVisible(),
      });
      expect(lost).toBe(1);
      const [document, ...others] = await stored(fixture);
      expect(others).toEqual([]);

      await db
        .update(claimInformationRequestEvidence)
        .set({
          acknowledgedAt: new Date(),
          acknowledgedByStaffId: sql`(SELECT responsible_staff_id FROM claim_information_requests WHERE id = ${fixture.requestId})`,
        })
        .where(eq(claimInformationRequestEvidence.requestId, fixture.requestId));

      // 3. The office closes its request with that document while the member still does not know.
      await db
        .update(claimInformationRequests)
        .set({
          status: 'fulfilled',
          fulfilledAt: new Date(),
          fulfilledByStaffId: sql`${claimInformationRequests.responsibleStaffId}`,
          fulfilledDocumentId: document.id,
        })
        .where(
          and(
            eq(claimInformationRequests.tenantId, fixture.tenantId),
            eq(claimInformationRequests.id, fixture.requestId)
          )
        );

      // 4. The same attempt again: one document, and now its confirmation.
      await sendMemberFile(page, estimate.name);
      expect(await stored(fixture)).toHaveLength(1);
      const evidence = await db.query.claimInformationRequestEvidence.findMany({
        where: and(
          eq(claimInformationRequestEvidence.tenantId, fixture.tenantId),
          eq(claimInformationRequestEvidence.requestId, fixture.requestId)
        ),
      });
      expect(evidence).toHaveLength(1);
      expect(evidence[0]?.documentId).toBe(document.id);
      const copy = (countryOf(info) === 'mk' ? mk : sq).claims.memberCase;
      const receipt = seen(page, 'member-upload-received');
      await expect(receipt.getByText(copy.request.seen, { exact: true })).toBeVisible();
      await expect(receipt.getByText(copy.request.closedWith, { exact: true })).toBeVisible();
      await expect(receipt.getByText(copy.received.pendingReview, { exact: true })).toHaveCount(0);
    });
  });

  test('is closed to a member of the other country', async ({ authenticatedPage: page }, info) => {
    const other = countryOf(info) === 'mk' ? 'ks' : 'mk';
    await withUploadCase(other, async fixture => {
      const documentId = `foreign-${fixture.claimId}`;
      await db.insert(claimDocuments).values({
        id: documentId,
        tenantId: fixture.tenantId,
        accessTenantId: fixture.tenantId,
        claimId: fixture.claimId,
        name: 'foreign.pdf',
        filePath: `pii/tenants/${fixture.tenantId}/claims/${fixture.claimId}/foreign.pdf`,
        fileType: 'application/pdf',
        fileSize: 10,
        uploadedBy: fixture.memberId,
      });
      const detail = routes.memberClaimDetail(fixture.claimId, info);
      for (const path of [
        detail,
        `${detail}/upload`,
        `${detail}/upload?request=${fixture.requestId}`,
        `${detail}/upload/received/${documentId}`,
      ]) {
        await gotoApp(page, path, info, { marker: 'not-found-page' });
        await expect(page.getByTestId('not-found-page').filter({ visible: true })).toBeVisible();
        for (const text of [
          'Upload steps case',
          'Repair estimate',
          'foreign.pdf',
          fixture.claimNumber,
        ])
          await expect(page.locator('body')).not.toContainText(text);
      }
      // The list of the own documents, read under the restricted role, has nothing of that case.
      await gotoApp(page, `/${routes.getLocale(info)}/member/documents`, info, {
        marker: 'member-documents-page-ready',
      });
      await expect(seen(page, 'member-documents-page-ready')).not.toContainText('foreign.pdf');
      await expect(page.getByTestId(`member-documents-claim-${fixture.claimId}`)).toHaveCount(0);
    });
  });
});
