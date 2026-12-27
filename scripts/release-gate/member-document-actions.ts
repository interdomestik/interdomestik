const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { MARKERS, SELECTORS, TIMEOUTS } = require('./config.ts');

const DOCUMENT_ROW_SELECTOR = '[data-testid="member-document-row"]';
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

/** The frame that asked; null while its page is not announced yet. */
function frameOf(request) {
  try {
    return request.frame();
  } catch {
    return null;
  }
}

/**
 * Counts every page that the context opens. The browser announces a page only after its first
 * answer, so a navigation that belongs to no announced page counts as a page too; the next step of
 * a redirect does not, it is the same page.
 */
function watchPages(context) {
  const pages = [];
  const early = [];
  const onPage = opened => pages.push(opened);
  const onRequest = request => {
    if (request.isNavigationRequest() && !frameOf(request)) early.push(request);
  };
  context.on('page', onPage);
  context.on('request', onRequest);
  const isOrphan = request =>
    !request.redirectedFrom() && !pages.includes(frameOf(request)?.page());
  return {
    pages,
    hasAnother: () => pages.length + early.filter(isOrphan).length > 1,
    stop: () => {
      context.off('page', onPage);
      context.off('request', onRequest);
    },
  };
}

/**
 * Hands the server's own answers for this one address to the browser and keeps each under its own
 * request. The bytes are read on the way: once a page shows or downloads a PDF, the browser no
 * longer gives them out.
 */
async function keepInlineAnswers(context, isExpected) {
  const answers = new Map();
  const handler = async route => {
    const request = route.request();
    if (!request.isNavigationRequest()) return route.fallback();
    try {
      const answer = await route.fetch({ maxRedirects: 0 });
      const body = await answer.body();
      const headers = { ...answer.headers() };
      // The bytes are already unpacked; the browser gets them with their real length.
      delete headers['content-encoding'];
      delete headers['content-length'];
      const status = answer.status();
      answers.set(request, { body, headers, status });
      await route.fulfill({ status, headers, body });
    } catch (error) {
      answers.set(request, { error });
      await route.abort().catch(() => {});
    }
  };
  await context.route(isExpected, handler);
  return { answers, stop: () => context.unroute(isExpected, handler) };
}

/** Clicks the link and gives the first answer that the main frame of the opened page received. */
async function openInlinePage(context, link, isExpected, answers) {
  const opening = context.waitForEvent('page', { timeout: TIMEOUTS.download });
  const isMain = async response => {
    if (!response.request().isNavigationRequest()) return false;
    // The answer comes before the browser announces the page; only then has its request a frame.
    const opened = await opening;
    return frameOf(response.request()) === opened.mainFrame();
  };
  const [response, opened] = await Promise.all([
    context.waitForEvent('response', { predicate: isMain, timeout: TIMEOUTS.download }),
    opening,
    link.click({ timeout: TIMEOUTS.action }),
  ]);
  if (!isExpected(response.url())) throw new Error('the opened page has another address');
  const notFound = await opened
    .getByTestId(MARKERS.notFound)
    .isVisible({ timeout: TIMEOUTS.quickMarker })
    .catch(() => false);
  if (notFound) throw new Error('not-found page');
  return answers.get(response.request());
}

/**
 * The proof does not guess which page a click has opened: exactly one page may open from before the
 * click until the end. In a release under test any other one is a finding of its own.
 */
async function openOnlyPage(page, link, isExpected) {
  const context = page.context();
  const watch = watchPages(context);
  const { answers, stop } = await keepInlineAnswers(context, isExpected);
  try {
    const outcome = await openInlinePage(context, link, isExpected, answers).catch(error => ({
      error,
    }));
    // Time for a page that opens late.
    await page.waitForTimeout(TIMEOUTS.quickMarker);
    if (watch.hasAnother()) throw new Error('another page opened during the proof');
    if (!outcome.error) return outcome;
    const [opened] = watch.pages;
    const broken = [...answers].find(
      ([request, answer]) => answer.error && opened && frameOf(request) === opened.mainFrame()
    );
    throw broken?.[1].error ?? outcome.error;
  } finally {
    watch.stop();
    await stop();
    await Promise.all(watch.pages.map(opened => opened.close().catch(() => {})));
  }
}

/** View: the link of this row opens a page of its own, answered with the uploaded document. */
async function proveView(page, row, upload, site) {
  const link = row.getByRole('link', { name: SELECTORS.inlineViewButtonName });
  const href = await link.getAttribute('href', { timeout: TIMEOUTS.action });
  const idOf = address => inlineDocumentId(address, page.url(), site);
  const id = idOf(href);
  if (!id) throw new Error('the link names no document of this site');
  const answer = await openOnlyPage(page, link, address => idOf(address) === id);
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
