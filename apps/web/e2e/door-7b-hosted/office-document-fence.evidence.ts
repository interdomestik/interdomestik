import { routes } from '../routes';
import { checkDocument, pdf } from './documents';
import { test } from './hosted.fixture';
import { hosted, requireProof } from './hosted-origin';

if (hosted().plan.office) {
  test('closed office document', async ({ journey }) => {
    const { office, documents } = hosted().plan;
    requireProof(office);
    await journey('KS_STAFF', async page => {
      await checkDocument(page, documents.KS_ANCHOR, 'allow', 'KS_ANCHOR');
      await checkDocument(page, office, 'deny', 'office');
      const panel = page.getByTestId('staff-claim-documents');
      await page.goto(routes.staffClaimDetail(documents.KS_ANCHOR.claimId, 'sq'));
      await panel.getByText(pdf('KS_ANCHOR').name, { exact: true }).waitFor();
      await page.goto(routes.staffClaimDetail(office.claimId, 'sq'));
      await page.getByTestId('staff-claim-detail-ready').waitFor();
      requireProof(!(await page.locator('body').innerText()).includes(pdf('office').name));
      requireProof((await panel.getByTestId('ops-document-row').count()) === 0);
    });
  });
}
