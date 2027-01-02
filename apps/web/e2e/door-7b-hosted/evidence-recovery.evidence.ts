import { expect, type Page } from '@playwright/test';
import { z } from 'zod';
import { assertEvidenceStoragePath } from '../../src/features/claims/upload/server/storage-path';
import sq from '../../src/messages/sq/claims.json';
import { routes } from '../routes';
import { transfers, type Transfer } from './catalogue';
import { checkDocument, paths, pdf } from './documents';
import { test } from './hosted.fixture';
import { hosted, id, origin, requireProof, type Plan } from './hosted-origin';

type FileSample = ReturnType<typeof pdf>;

// Drop one browser response, never reissue a request or extract a signed credential.
// The real client owns retry, including its original frozen operation and file.
async function interrupt(page: Page, scenario: Transfer, storage: string) {
  await page.evaluate(
    ({ scenario, storage }) => {
      const send = window.fetch.bind(window);
      let stored = false;
      window.fetch = async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        const put = url.origin === storage && request.method === 'PUT';
        const confirmation =
          stored &&
          url.origin === location.origin &&
          request.method === 'POST' &&
          request.headers.has('next-action');
        if (put && scenario === 'failed-upload') {
          window.fetch = send;
          throw new TypeError('Synthetic transfer interruption');
        }
        const response = await send(request);
        if (put && response.ok) stored = true;
        if (
          response.ok &&
          ((put && scenario === 'overwrite') || (confirmation && scenario === 'lost-confirmation'))
        ) {
          await response.clone().arrayBuffer();
          window.fetch = send;
          throw new TypeError('Synthetic response loss');
        }
        return response;
      };
    },
    { scenario, storage }
  );
}

async function signed(
  page: Page,
  scenario: Transfer,
  file: FileSample,
  claimId: string,
  storage: string
) {
  const results: { path: string; status: number }[] = [];
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === storage && response.request().method() === 'PUT') {
      results.push({ path: url.pathname, status: response.status() });
    }
  });
  const button = { name: sq.claims.claimsPro.actions.uploadEvidence, exact: true };
  await page
    .getByTestId('ops-documents-panel')
    .filter({ visible: true })
    .getByRole('button', button)
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles(file);
  const submit = dialog.getByRole('button', button);
  if (scenario !== 'signed') await interrupt(page, scenario, storage);
  await submit.click();
  if (scenario !== 'signed') {
    await expect(dialog.getByTestId('upload-recovery')).toBeVisible();
    await expect(dialog.locator('input[type=file]')).toBeDisabled();
    requireProof(results.length === (scenario === 'failed-upload' ? 0 : 1));
    await submit.click();
  }
  await expect(dialog).toBeHidden();
  requireProof(results.length === (scenario === 'overwrite' ? 2 : 1));
  const first = results[0];
  requireProof(first.status >= 200 && first.status < 300);
  if (scenario === 'overwrite') {
    requireProof(results[1].path === first.path && [400, 409].includes(results[1].status));
  }
  const prefix = '/storage/v1/object/upload/sign/claim-evidence/';
  requireProof(first.path.startsWith(prefix));
  const storagePath = first.path.slice(prefix.length);
  const fileId = id.parse(
    storagePath
      .split('/')
      .at(-1)
      ?.replace(/\.pdf$/u, '')
  );
  return { fileId, storagePath, claimId };
}

async function multipart(page: Page, file: FileSample, plan: Plan, claimId: string) {
  // Only the deployed W3 caller can supply the pre-issued intent. Observe its public result.
  const controls = plan.multipart;
  await page.getByTestId(controls.trigger).click();
  await page.getByTestId(controls.file).setInputFiles(file);
  const endpoint = origin + '/api/claims/evidence-upload?claimId=' + claimId;
  const [reply] = await Promise.all([
    page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'POST'),
    page.getByTestId(controls.submit).click(),
  ]);
  requireProof(
    reply.status() === 200 &&
      reply.request().headers()['content-type']?.startsWith('multipart/form-data;')
  );
  requireProof(Boolean(await reply.request().headerValue(controls.intentHeader)));
  return z
    .object({ success: z.literal(true), fileId: id, storagePath: z.string() })
    .parse(await reply.json());
}

for (const scenario of transfers) {
  test(`transfer ${scenario}`, async ({ journey }, info) => {
    const { plan, storageOrigin } = hosted();
    const { claimId } = plan.documents.KS_ANCHOR;
    const label = `${plan.run}-${scenario}`;
    const file = pdf(label);
    let documentId = '';
    await journey('KS_MEMBER', async page => {
      const path = routes.memberClaimDetail(claimId, 'sq');
      await page.goto(path);
      const rows = page
        .getByTestId('ops-document-row')
        .filter({ hasText: file.name, visible: true });
      await page.getByTestId('member-claim-progress-summary').waitFor();
      await expect(rows).toHaveCount(0);
      const { fileId, storagePath } =
        scenario === 'multipart'
          ? await multipart(page, file, plan, claimId)
          : await signed(page, scenario, file, claimId, storageOrigin);
      assertEvidenceStoragePath({
        shape: 'assigned',
        tenantId: 'tenant_ks',
        claimId,
        bucket: 'claim-evidence',
        expectedBucket: 'claim-evidence',
        fileId,
        storagePath,
      });
      requireProof(storagePath.endsWith('.pdf'));
      documentId = fileId;
      await page.goto(path);
      await expect(rows).toHaveCount(1);
      await checkDocument(page, { claimId, documentId }, 'allow', label);
    });
    await journey('KS_STAFF', async page => {
      await page.goto(routes.staffClaimDetail(claimId, 'sq'));
      const row = page
        .getByTestId('staff-claim-documents')
        .getByTestId('ops-document-row')
        .filter({ hasText: file.name });
      await expect(row).toHaveCount(1);
      await expect(row.locator('a[href]').filter({ hasText: 'Shkarko' })).toHaveAttribute(
        'href',
        paths({ claimId, documentId }).download
      );
      await checkDocument(page, { claimId, documentId }, 'allow', label);
    });
    info.annotations.push({ type: 'published', description: documentId });
  });
}
