import { and, claimInformationRequests, db, eq } from '@interdomestik/database';

import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { uploadMemberFile } from '../utils/member-upload';
import { gotoApp } from '../utils/navigation';
import { openMemberCaseSection } from './member-case-section.fixture';
import { visible } from './member-cases-server.fixture';
import { countryOf, withUploadCase } from './member-upload-steps.fixture';

test('a card upload followed by Back still lets a stale next step redirect', async ({
  authenticatedPage: page,
}, info) => {
  // Run this database-backed upload flow once per tenant in the full KS/SQ and MK/MK gates.
  test.skip(
    !['gate-ks-sq', 'gate-mk-mk'].includes(info.project.name),
    'The two member locale lanes own this fixture'
  );
  test.setTimeout(120_000);

  await withUploadCase(countryOf(info), async f => {
    // Put this synthetic request first for the shared member.
    await db
      .update(claimInformationRequests)
      .set({ dueAt: new Date('1970-01-02T00:00:00Z') })
      .where(
        and(
          eq(claimInformationRequests.tenantId, f.tenantId),
          eq(claimInformationRequests.id, f.requestId)
        )
      );

    const documents = `${routes.member(info)}/documents`;
    const detail = routes.memberClaimDetail(f.claimId, info);
    const upload = `${detail}/upload?request=${f.requestId}`;
    const markedUpload = `${upload}&step=next`;
    const next = visible(page, 'member-documents-turn-upload');
    await gotoApp(page, documents, info, { marker: 'member-documents-page-ready' });
    await expect(next).toHaveAttribute('href', markedUpload);
    await visible(page, `member-documents-claim-${f.claimId}`)
      .locator(`a[href="${detail}"]`)
      .click();
    const card = `#information-request-${f.requestId}`;
    await openMemberCaseSection(page, card);
    await visible(page, 'member-claim-detail-page')
      .locator(card)
      .getByTestId('member-claim-upload')
      .click();
    await expect(page).toHaveURL(url => url.pathname + url.search === upload);
    await expect(visible(page, 'member-upload-page-ready')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(url => url.pathname === detail);
    await page.goBack();
    await expect(page).toHaveURL(url => url.pathname === documents);

    const otherTab = await page.context().newPage();
    try {
      await gotoApp(otherTab, upload, info, { marker: 'member-upload-page-ready' });
      await uploadMemberFile(otherTab, {
        name: 'repair-estimate.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\nsynthetic estimate\n%%EOF'),
      });
    } finally {
      await otherTab.close();
    }

    await expect(next).toHaveAttribute('href', markedUpload);
    await next.click();
    await expect(page).toHaveURL(url => url.pathname === detail && !url.search);
    await expect(visible(page, 'member-claim-detail-page')).toBeVisible();
    await expect(visible(page, 'member-upload-page-ready')).toHaveCount(0);
  });
});
