const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { MARKERS, SELECTORS, TIMEOUTS } = require('./config.ts');

const DOCUMENT_ROW_SELECTOR = '[data-testid="member-document-row"]';
const DOWNLOAD_PATH = /^\/api\/documents\/([^/]+)\/download$/;

const digestOf = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

/** The id of the document whose inline page this address is; null for any other address. */
function inlineDocumentId(address, base) {
  const url = new URL(address, base);
  const [, id] = DOWNLOAD_PATH.exec(url.pathname) ?? [];
  return id && url.searchParams.get('disposition') === 'inline' ? id : null;
}

/** The answer is the document only when it is the uploaded file, byte for byte. */
function requireSameDocument(body, uploaded) {
  if (body.length === 0) throw new Error('empty file');
  if (!body.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('not a PDF');
  if (digestOf(body) !== digestOf(uploaded)) throw new Error('not the uploaded file');
}

/** Download: the browser really receives the uploaded file under the name of the upload. */
async function proveDownload(page, row, upload) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: TIMEOUTS.download }),
    row
      .getByRole('button', { name: SELECTORS.downloadButtonName })
      .click({ timeout: TIMEOUTS.action }),
  ]);
  const name = download.suggestedFilename();
  if (name !== upload.name) throw new Error(`unexpected file name ${name}`);
  const body = fs.readFileSync(await download.path());
  requireSameDocument(body, upload.bytes);
  return `file=${name} bytes=${body.length}`;
}

/**
 * Hands the server's own answer for this one document to the browser and keeps its bytes. They are
 * read on the way: once a page shows or downloads a PDF, the browser no longer gives its bytes out.
 */
async function keepInlineAnswer(context, id, base) {
  const isClicked = url => inlineDocumentId(url, base) === id;
  const kept = {};
  const handler = async route => {
    try {
      const answer = await route.fetch({ maxRedirects: 0 });
      const body = await answer.body();
      const headers = { ...answer.headers() };
      // The bytes are already unpacked; the browser gets them with their real length.
      delete headers['content-encoding'];
      delete headers['content-length'];
      Object.assign(kept, { body, headers, status: answer.status() });
      await route.fulfill({ status: kept.status, headers, body });
    } catch (error) {
      kept.error = error;
      await route.abort().catch(() => {});
    }
  };
  await context.route(isClicked, handler);
  return { isClicked, kept, stop: () => context.unroute(isClicked, handler) };
}

/** View: the link of this row opens a page of its own, answered with the uploaded document. */
async function proveView(page, row, upload) {
  const link = row.getByRole('link', { name: SELECTORS.inlineViewButtonName });
  const id = inlineDocumentId(
    await link.getAttribute('href', { timeout: TIMEOUTS.action }),
    page.url()
  );
  if (!id) throw new Error('the link names no document');
  const { isClicked, kept, stop } = await keepInlineAnswer(page.context(), id, page.url());
  try {
    const [, popup] = await Promise.all([
      page.context().waitForEvent('response', {
        predicate: response => isClicked(response.url()),
        timeout: TIMEOUTS.download,
      }),
      page.waitForEvent('popup', { timeout: TIMEOUTS.download }),
      link.click({ timeout: TIMEOUTS.action }),
    ]);
    const notFound = await popup
      .getByTestId(MARKERS.notFound)
      .isVisible({ timeout: TIMEOUTS.quickMarker })
      .catch(() => false);
    await popup.close().catch(() => {});
    if (notFound) throw new Error('not-found page');
  } catch (error) {
    throw kept.error ?? error;
  } finally {
    await stop();
  }
  const type = String(kept.headers['content-type'] || '');
  const disposition = String(kept.headers['content-disposition'] || '');
  if (kept.status !== 200) throw new Error(`status ${kept.status}`);
  if (!type.startsWith('application/pdf')) throw new Error(`content type ${type || 'missing'}`);
  if (!disposition.startsWith('inline')) throw new Error(`disposition ${disposition || 'missing'}`);
  requireSameDocument(kept.body, upload.bytes);
  return `document=${id} status=200 type=${type} bytes=${kept.body.length}`;
}

async function attempt(action, uploadName, prove) {
  try {
    return { evidence: `${action.toLowerCase()} proven ${await prove()}`, signatures: [] };
  } catch (error) {
    const [message] = String(error.message || error).split('\n');
    return {
      evidence: `${action.toLowerCase()} failed`,
      signatures: [`P1.2_${action}_FAILED file=${uploadName} message=${message}`],
    };
  }
}

/** Both ways to a stored document are proven on their own: one that works never hides the other. */
async function proveMemberDocumentActions(page, uploadPath) {
  const upload = { name: path.basename(uploadPath), bytes: fs.readFileSync(uploadPath) };
  const row = page.locator(DOCUMENT_ROW_SELECTOR).filter({ hasText: upload.name });
  await row.waitFor({ state: 'visible', timeout: TIMEOUTS.marker });
  const download = await attempt('DOWNLOAD', upload.name, () => proveDownload(page, row, upload));
  const view = await attempt('VIEW', upload.name, () => proveView(page, row, upload));
  return {
    evidence: [download.evidence, view.evidence],
    signatures: [...download.signatures, ...view.signatures],
  };
}

module.exports = { DOCUMENT_ROW_SELECTOR, proveMemberDocumentActions };
