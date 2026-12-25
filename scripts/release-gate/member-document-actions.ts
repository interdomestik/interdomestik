const fs = require('node:fs');

const { MARKERS, SELECTORS, TIMEOUTS } = require('./config.ts');

const DOCUMENT_ROW_SELECTOR = '[data-testid="member-document-row"]';

function isInlineDocumentResponse(response) {
  const url = new URL(response.url());
  return (
    /^\/api\/documents\/[^/]+\/download$/.test(url.pathname) &&
    url.searchParams.get('disposition') === 'inline'
  );
}

/** Download: the browser really receives a file under the name of the upload, and it is not empty. */
async function proveDownload(page, row, uploadName) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: TIMEOUTS.download }),
    row
      .getByRole('button', { name: SELECTORS.downloadButtonName })
      .click({ timeout: TIMEOUTS.action }),
  ]);
  const name = download.suggestedFilename();
  if (name !== uploadName) throw new Error(`unexpected file name ${name}`);
  const bytes = fs.statSync(await download.path()).size;
  if (bytes === 0) throw new Error('empty file');
  return `file=${name} bytes=${bytes}`;
}

/**
 * View: the link opens a page of its own and the server answers it with the document itself. The
 * answer is read, not the picture: a browser without a PDF viewer shows nothing.
 */
async function proveView(page, row) {
  const [response, popup] = await Promise.all([
    page.context().waitForEvent('response', {
      predicate: isInlineDocumentResponse,
      timeout: TIMEOUTS.download,
    }),
    page.waitForEvent('popup', { timeout: TIMEOUTS.download }),
    row
      .getByRole('link', { name: SELECTORS.inlineViewButtonName })
      .click({ timeout: TIMEOUTS.action }),
  ]);
  const notFound = await popup
    .getByTestId(MARKERS.notFound)
    .isVisible({ timeout: TIMEOUTS.quickMarker })
    .catch(() => false);
  await popup.close().catch(() => {});
  const headers = response.headers();
  const type = String(headers['content-type'] || '');
  const disposition = String(headers['content-disposition'] || '');
  if (response.status() !== 200) throw new Error(`status ${response.status()}`);
  if (notFound) throw new Error('not-found page');
  if (!type.startsWith('application/pdf')) throw new Error(`content type ${type || 'missing'}`);
  if (!disposition.startsWith('inline')) throw new Error(`disposition ${disposition || 'missing'}`);
  return `status=200 type=${type}`;
}

/** Both ways to a stored document are proven on their own: one that works never hides the other. */
async function proveMemberDocumentActions(page, uploadName) {
  const evidence = [];
  const signatures = [];
  const row = page.locator(DOCUMENT_ROW_SELECTOR).filter({ hasText: uploadName });
  await row.waitFor({ state: 'visible', timeout: TIMEOUTS.marker });
  for (const [action, prove] of [
    ['DOWNLOAD', () => proveDownload(page, row, uploadName)],
    ['VIEW', () => proveView(page, row)],
  ]) {
    try {
      evidence.push(`${action.toLowerCase()} proven ${await prove()}`);
    } catch (error) {
      const [message] = String(error.message || error).split('\n');
      evidence.push(`${action.toLowerCase()} failed`);
      signatures.push(`P1.2_${action}_FAILED file=${uploadName} message=${message}`);
    }
  }
  return { evidence, signatures };
}

module.exports = { DOCUMENT_ROW_SELECTOR, proveMemberDocumentActions };
