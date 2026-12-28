import { openStaffCaseRow } from './staff-case-disclosures';
import { openMemberCaseSection, visibleMemberCaseWords } from './member-case-section.fixture';
import {
  and,
  auditLog,
  claimInformationRequestEvidence,
  claimInformationRequests,
  claims,
  db,
  eq,
} from '@interdomestik/database';
import { formatPilotDateTime } from '../../src/lib/utils/date';
import { expect, test } from '../fixtures/auth.fixture';
import { gotoApp } from '../utils/navigation';
import { routes } from '../routes';
import { uploadMemberFile } from '../utils/member-upload';
import {
  establishDraftTenantContext,
  idaBaseURL,
  openMemberContext,
} from './member-staff-evidence-journey.fixture';
import { withInformationRequestFixture } from './information-request.fixture';

test('staff request, member evidence and assigned-staff acknowledgement round trip', async ({
  staffPage,
  browser,
}, testInfo) => {
  // This fixture owns KS tenant identities; other locale projects must not reuse its records.
  test.skip(testInfo.project.name !== 'gate-ks-sq', 'S4 owns its isolated KS verification fixture');
  test.setTimeout(120_000);
  await withInformationRequestFixture(async fixture => {
    const before = await db.query.claims.findFirst({ where: eq(claims.id, fixture.claimId) });
    await gotoApp(staffPage, routes.staffClaimDetail(fixture.claimId, testInfo), testInfo, {
      marker: 'staff-claim-detail-ready',
    });
    await openStaffCaseRow(staffPage.getByTestId('staff-information-request-form'));
    const form = staffPage.getByTestId('staff-information-request-form').filter({ visible: true });
    await expect(form).toHaveCount(1);
    await expect(form).toBeVisible();
    await form.locator('[name="requestedInformation"]').fill('S4 repair estimate');
    await form
      .locator('[name="explanationForMember"]')
      .fill('S4 member-visible assessment explanation');
    await form.locator('[name="dueAt"]').fill('2000-01-02T10:00');
    await form.getByRole('button', { name: 'Dërgo kërkesën', exact: true }).click();
    await expect(form.getByRole('status')).toHaveText('Kërkesa për informacion u ruajt.');
    const rows = await db
      .select()
      .from(claimInformationRequests)
      .where(
        and(
          eq(claimInformationRequests.tenantId, fixture.tenantId),
          eq(claimInformationRequests.claimId, fixture.claimId)
        )
      );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      responsibleStaffId: fixture.staffId,
      createdByStaffId: fixture.staffId,
      slaPosture: 'incomplete',
      status: 'open',
    });
    expect(await db.query.claims.findFirst({ where: eq(claims.id, fixture.claimId) })).toEqual(
      before
    );
    const baseURL = idaBaseURL(testInfo);
    const member = await openMemberContext(browser, baseURL);
    try {
      await establishDraftTenantContext(member.page, baseURL, routes.getLocale(testInfo));
      await member.page.setViewportSize({ width: 390, height: 844 });
      await gotoApp(member.page, routes.member(testInfo), testInfo, {
        baseURL,
        marker: 'member-dashboard-ready',
      });
      const dashboard = member.page.getByTestId('member-dashboard-ready').filter({ visible: true });
      const turn = member.page.getByTestId('member-turn').filter({ visible: true });
      await expect(turn).toHaveCount(1);
      await expect(turn.getByText('Radha juaj', { exact: true })).toBeVisible();
      await expect(turn.getByRole('heading', { name: 'S4 repair estimate' })).toBeVisible();
      await expect(turn).toContainText('S4 repair estimate');
      // The approved WP-18 member home has a 60-word budget before opening disclosures.
      expect(await visibleMemberCaseWords(dashboard)).toBeLessThanOrEqual(60);
      await turn.locator('summary').click();
      await expect(turn.getByText('S4 member-visible assessment explanation')).toBeVisible();
      await expect(turn.getByText(/Mund ta ngarkoni ende dokumentin\./u)).toBeVisible();
      await expect(turn).toContainText('Afati i siguruesit');
      await expect(turn).toContainText('Ende i pakonfirmuar.');
      await expect(turn.locator('time')).toHaveCount(1);
      const dueAt = rows[0].dueAt.toISOString();
      const officeTime = formatPilotDateTime(dueAt, 'sq', '');
      await expect(turn.locator('time')).toHaveAttribute('datetime', dueAt);
      await expect(turn.locator('time')).toHaveText(officeTime);
      await expect(turn).not.toContainText(fixture.privateNote);
      const cta = turn.getByRole('link', { name: 'Hapni kërkesën për dokumentin' });
      const requestAnchor = `information-request-${rows[0].id}`;
      const claimPath = routes.memberClaimDetail(fixture.claimId, testInfo);
      await expect(cta).toHaveAttribute('href', `${claimPath}#${requestAnchor}`);
      await cta.click();
      await expect(member.page).toHaveURL(
        url => url.pathname === claimPath && url.hash === `#${requestAnchor}`
      );
      const hero = member.page.getByTestId('member-case-hero').filter({ visible: true });
      await expect(hero.getByText('S4 repair estimate')).toBeVisible();
      await expect(hero.getByText('S4 member-visible assessment explanation')).toBeVisible();
      const card = member.page.getByTestId('claim-information-request').filter({ visible: true });
      await expect(card).toHaveAttribute('id', requestAnchor);
      await expect(card).toBeInViewport();
      await expect(card).toHaveCount(1);
      await expect(card).toContainText('S4 repair estimate');
      await expect(card).toContainText('S4 member-visible assessment explanation');
      // The member needs no id of the request.
      await expect(card).not.toContainText(rows[0].id);
      await expect(card.locator('time')).toHaveAttribute('datetime', dueAt);
      await expect(card.locator('time')).toHaveText(officeTime);
      await expect(member.page.locator('body')).not.toContainText(fixture.privateNote);
      const html = await member.page.content();
      expect(html).not.toContain(rows[0].correlationId);
      expect(html).not.toContain(fixture.staffId);
      const upload = card.getByTestId('member-claim-upload');
      const uploadHref = `${routes.memberClaimDetail(fixture.claimId, testInfo)}/upload?request=${rows[0].id}`;
      await expect(card).toBeFocused();
      await member.page.keyboard.press('Tab');
      await expect(upload).toBeFocused();
      await expect(upload).toHaveAccessibleName('Shtoni dokumentin');
      await expect(upload).toHaveAttribute('href', uploadHref);
      await expect(hero.getByRole('link', { name: 'Shtoni dokumentin' })).toHaveAttribute(
        'href',
        uploadHref
      );
      await expect(member.page.locator(`a[href="${uploadHref}"]`)).toHaveCount(2);
      await expect(member.page.getByTestId('staff-information-request-form')).toHaveCount(0);
      await member.page.keyboard.press('Enter');
      await uploadMemberFile(member.page, {
        name: 'request-evidence.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\nrequest-linked evidence\n%%EOF'),
      });
      await member.page
        .getByTestId('member-upload-received')
        .getByRole('link', { name: 'Kthehuni te rasti' })
        .click();
      await openMemberCaseSection(member.page, `#${requestAnchor}`);
      await expect(card).toContainText('request-evidence.pdf', { timeout: 15_000 });
      await expect(card).toContainText('Radha e zyrës');
      await gotoApp(member.page, routes.member(testInfo), testInfo, {
        baseURL,
        marker: 'member-dashboard-ready',
      });
      await expect(dashboard).toBeVisible();
      await expect(dashboard.getByTestId('member-turn-empty')).toBeAttached();
      await expect(turn).toHaveCount(0);
      await member.page.goBack();
      await openMemberCaseSection(member.page, `#${requestAnchor}`);
      await expect(card).toContainText('request-evidence.pdf');
      const [submittedEvidence] = await db
        .select()
        .from(claimInformationRequestEvidence)
        .where(eq(claimInformationRequestEvidence.requestId, rows[0].id));
      expect(submittedEvidence).toMatchObject({
        tenantId: fixture.tenantId,
        claimId: fixture.claimId,
        requestId: rows[0].id,
        acknowledgedAt: null,
      });
      const memberDownloadButton = card.getByRole('button', { name: 'Shkarko' });
      const signedUrlResponsePromise = member.page.waitForResponse(response => {
        const url = new URL(response.url());
        return (
          response.request().method() === 'GET' &&
          url.pathname === `/api/documents/${submittedEvidence.documentId}`
        );
      });
      const memberDownloadPromise = member.page.waitForEvent('download');
      await memberDownloadButton.click();
      const [signedUrlResponse, memberDownload] = await Promise.all([
        signedUrlResponsePromise,
        memberDownloadPromise,
      ]);
      expect(signedUrlResponse.status()).toBe(200);
      expect(signedUrlResponse.headers()['cache-control']).toBe('private, no-store, max-age=0');
      expect(signedUrlResponse.headers()['referrer-policy']).toBe('no-referrer');
      expect(memberDownload.suggestedFilename()).toBe('request-evidence.pdf');
      await expect(memberDownload.path()).resolves.toBeTruthy();
      await expect(card.getByRole('status')).toContainText('Shkarkimi filloi');
      await gotoApp(staffPage, routes.staffClaimDetail(fixture.claimId, testInfo), testInfo, {
        marker: 'staff-claim-detail-ready',
      });
      await openStaffCaseRow(staffPage.getByTestId('claim-information-request'));
      const staffCard = staffPage
        .getByTestId('claim-information-request')
        .filter({ visible: true });
      await expect(staffCard).toContainText('request-evidence.pdf');
      const downloadLink = staffCard.getByRole('link', { name: 'Shkarko' });
      await expect(downloadLink).toBeVisible();
      await staffCard.getByRole('button', { name: 'Konfirmo provën' }).click();
      await expect(staffCard).toContainText('Prova u konfirmua', { timeout: 15_000 });
      const downloadPromise = staffPage.waitForEvent('download');
      await downloadLink.click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe('request-evidence.pdf');
      await expect(download.path()).resolves.toBeTruthy();

      const [association] = await db
        .select()
        .from(claimInformationRequestEvidence)
        .where(eq(claimInformationRequestEvidence.requestId, rows[0].id));
      expect(association).toMatchObject({
        tenantId: fixture.tenantId,
        claimId: fixture.claimId,
        requestId: rows[0].id,
        acknowledgedByStaffId: fixture.staffId,
      });
      expect(association.acknowledgedAt).toBeInstanceOf(Date);
      expect(
        await db
          .select({ id: auditLog.id })
          .from(auditLog)
          .where(
            and(
              eq(auditLog.action, 'claim_information_request.evidence_acknowledged'),
              eq(auditLog.entityId, rows[0].id)
            )
          )
      ).toHaveLength(1);
      expect(await db.query.claims.findFirst({ where: eq(claims.id, fixture.claimId) })).toEqual(
        before
      );
      await gotoApp(member.page, claimPath, testInfo, {
        baseURL,
        marker: 'member-claim-detail-page',
      });
      const confirmation = member.page
        .getByTestId('member-claim-detail-page')
        .filter({ visible: true })
        .locator('details')
        .filter({ has: member.page.locator(`#${requestAnchor}`) });
      await expect(confirmation).toHaveJSProperty('open', false);
      await expect(
        confirmation.locator(':scope > summary').getByText('Zyra e ka parë këtë dokument.')
      ).toBeVisible();
      await openMemberCaseSection(member.page, `#${requestAnchor}`);
      await expect(card).toContainText('Zyra e ka parë këtë dokument.');

      await gotoApp(staffPage, routes.staffClaimDetail(fixture.claimId, testInfo), testInfo, {
        marker: 'staff-claim-detail-ready',
      });
      await openStaffCaseRow(staffPage.getByTestId('claim-information-request'));
      await expect(staffCard).toContainText('Konfirmuar nga stafi');
      await staffCard.getByRole('checkbox', { name: /request-evidence\.pdf/u }).check();
      await staffCard
        .getByRole('button', { name: 'Shëno kërkesën të përmbushur me këtë dokument' })
        .click();
      await expect(staffCard.getByTestId('information-request-status')).toContainText(
        'E përmbushur'
      );
      await expect(staffCard.getByTestId('information-request-next-action')).toContainText(
        'Nuk ka veprim tjetër'
      );
      const [fulfilledRequest] = await db
        .select()
        .from(claimInformationRequests)
        .where(eq(claimInformationRequests.id, rows[0].id));
      expect(fulfilledRequest).toMatchObject({
        status: 'fulfilled',
        fulfilledByStaffId: fixture.staffId,
        fulfilledDocumentId: submittedEvidence.documentId,
      });
      expect(fulfilledRequest.fulfilledAt).toBeInstanceOf(Date);
      expect(
        await db
          .select({ id: auditLog.id })
          .from(auditLog)
          .where(
            and(
              eq(auditLog.action, 'claim_information_request.fulfilled'),
              eq(auditLog.entityId, rows[0].id)
            )
          )
      ).toHaveLength(1);
      await member.page.reload();
      await openMemberCaseSection(member.page, `#${requestAnchor}`);
      await expect(card.getByTestId('information-request-status')).toHaveText('E mbyllur');
      await expect(card.getByRole('link')).toHaveCount(0);
      expect(await db.query.claims.findFirst({ where: eq(claims.id, fixture.claimId) })).toEqual(
        before
      );
    } finally {
      await member.context.close();
    }
  });
});
