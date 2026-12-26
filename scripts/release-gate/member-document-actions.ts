const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { MARKERS, SELECTORS, TIMEOUTS } = require('./config.ts');

const DOCUMENT_ROW_SELECTOR = '[data-testid="member-document-row"]';
/** Set on the link for one click only; it never reaches the server. */
const CLICK_MARK = 'release-gate-click';
const DOWNLOAD_PATH = /^\/api\/documents\/([^/]+)\/download$/;

const digestOf = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

/** The id of the document whose inline page on this site the address is; null for any other. */
function inlineDocumentId(address, pageUrl, site) {
  const url = new URL(address, pageUrl);
  if (url.origin !== new URL(site).origin) return null;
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

/** The frame that asked; null while or where the browser names none. */
function frameOf(request) {
  try {
    return request.frame();
  } catch {
    return null;
  }
}

/**
 * Waits for the one request of the marked address, asks the server for the real one and keeps the
 * answer. The bytes are read on the way: once a page shows or downloads a PDF, the browser no
 * longer gives them out. Every other request passes untouched.
 */
async function keepMarkedAnswer(context, marked, address) {
  const own = { request: null, repeated: false };
  const { promise: answered, resolve, reject } = Promise.withResolvers();
  const isMarked = url => new URL(url).href === marked;
  const handler = async route => {
    own.repeated = own.request !== null;
    if (own.repeated) return route.abort();
    own.request = route.request();
    try {
      const answer = await route.fetch({
        url: address,
        maxRedirects: 0,
        timeout: TIMEOUTS.download,
      });
      const body = await answer.body();
      const headers = { ...answer.headers() };
      // The bytes are already unpacked; the browser gets them with their real length.
      delete headers['content-encoding'];
      delete headers['content-length'];
      const status = answer.status();
      resolve({ body, headers, status });
      await route.fulfill({ status, headers, body });
    } catch (error) {
      reject(error);
      await route.abort().catch(() => {});
    }
  };
  await context.route(isMarked, handler);
  return { answered, own, stop: () => context.unroute(isMarked, handler) };
}

/**
 * Clicks the link and gives the answer that the page opened by this click received in its main
 * frame. The mark in the address tells its request from any other to the same document.
 */
async function openInlinePage(page, link, href) {
  const address = new URL(href, page.url()).href;
  const marked = new URL(address);
  marked.searchParams.set(CLICK_MARK, crypto.randomUUID());
  const { answered, own, stop } = await keepMarkedAnswer(page.context(), marked.href, address);
  const setHref = value =>
    link.evaluate((element, next) => element.setAttribute('href', next), value, {
      timeout: TIMEOUTS.action,
    });
  try {
    await setHref(marked.href);
    const [popup, answer] = await Promise.all([
      page.waitForEvent('popup', {
        // The request comes before the browser announces its page; only then has it a frame.
        predicate: opened => own.request !== null && frameOf(own.request) === opened.mainFrame(),
        timeout: TIMEOUTS.download,
      }),
      answered,
      link.click({ timeout: TIMEOUTS.action }),
    ]);
    const notFound = await popup
      .getByTestId(MARKERS.notFound)
      .isVisible({ timeout: TIMEOUTS.quickMarker })
      .catch(() => false);
    await popup.close().catch(() => {});
    if (notFound) throw new Error('not-found page');
    if (own.repeated) throw new Error('the link asked more than once');
    return answer;
  } finally {
    await stop();
    await setHref(href).catch(() => {});
  }
}

/** View: the link of this row opens a page of its own, answered with the uploaded document. */
async function proveView(page, row, upload, site) {
  const link = row.getByRole('link', { name: SELECTORS.inlineViewButtonName });
  const href = await link.getAttribute('href', { timeout: TIMEOUTS.action });
  const id = inlineDocumentId(href, page.url(), site);
  if (!id) throw new Error('the link names no document of this site');
  const answer = await openInlinePage(page, link, href);
  const type = String(answer.headers['content-type'] || '');
  const disposition = String(answer.headers['content-disposition'] || '');
  if (answer.status !== 200) throw new Error(`status ${answer.status}`);
  if (!type.startsWith('application/pdf')) throw new Error(`content type ${type || 'missing'}`);
  if (!disposition.startsWith('inline')) throw new Error(`disposition ${disposition || 'missing'}`);
  requireSameDocument(answer.body, upload.bytes);
  return `document=${id} status=200 type=${type} bytes=${answer.body.length}`;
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

/**
 * Both ways to a stored document are proven on their own: one that works never hides the other.
 * `site` is the address of the release under test; an answer of any other origin proves nothing.
 */
async function proveMemberDocumentActions(page, uploadPath, site) {
  const upload = { name: path.basename(uploadPath), bytes: fs.readFileSync(uploadPath) };
  const row = page.locator(DOCUMENT_ROW_SELECTOR).filter({ hasText: upload.name });
  await row.waitFor({ state: 'visible', timeout: TIMEOUTS.marker });
  const download = await attempt('DOWNLOAD', upload.name, () => proveDownload(page, row, upload));
  const view = await attempt('VIEW', upload.name, () => proveView(page, row, upload, site));
  return {
    evidence: [download.evidence, view.evidence],
    signatures: [...download.signatures, ...view.signatures],
  };
}

module.exports = { DOCUMENT_ROW_SELECTOR, proveMemberDocumentActions };
