import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const require = createRequire(import.meta.url);
const {
  DOCUMENT_ROW_SELECTOR,
  proveMemberDocumentActions,
} = require('./member-document-actions.ts');

const folder = mkdtempSync(path.join(tmpdir(), 'member-document-actions-'));
after(() => rmSync(folder, { recursive: true, force: true }));
const file = (fileName, content) => {
  const target = path.join(folder, fileName);
  writeFileSync(target, content);
  return target;
};

const name = 'gate-upload-1.pdf';
const content = '%PDF-1.4 the uploaded file';
const foreign = '%PDF-1.4 the file of a neighbour';
const uploaded = file(name, content);
const base = 'https://app.example.test';
const inlineOf = id => `/api/documents/${id}/download?disposition=inline`;
const headers = {
  'content-type': 'application/pdf',
  'content-disposition': 'inline; filename="x"',
};
const never = () => Promise.reject(new Error('Timeout 8000ms exceeded'));

/** The rebuilt row: a list item with one link (View) and one button (Download). */
function documentsPage(fault = {}) {
  const view = {
    status: 200,
    headers,
    body: content,
    href: inlineOf('document-1'),
    notFound: false,
    opens: true,
    ...fault,
  };
  const opened = new URL(view.answers ?? view.href ?? '/', base).href;
  const routes = new Set();
  let shown;
  const popup = {
    getByTestId: () => ({ isVisible: () => Promise.resolve(view.notFound) }),
    close: () => Promise.resolve(),
  };
  const download = {
    suggestedFilename: () => view.fileName ?? name,
    path: () => Promise.resolve(view.file ?? uploaded),
  };
  const answer = {
    status: () => view.status,
    headers: () => view.headers,
    body: () => Promise.resolve(Buffer.from(view.body)),
  };
  // The page of the link asks the server through whatever stands on the way.
  const open = async () => {
    const [handler] = [...routes].filter(route => route.matches(new URL(opened)));
    await handler?.run({
      fetch: () => Promise.resolve(answer),
      fulfill: given => Promise.resolve((shown = given)),
      abort: () => Promise.resolve(),
    });
    return { url: () => opened, status: answer.status, headers: answer.headers };
  };
  const context = {
    route: (matches, run) => Promise.resolve(routes.add({ matches, run })),
    unroute: (_matches, run) => {
      for (const route of routes) if (route.run === run) routes.delete(route);
      return Promise.resolve();
    },
    waitForEvent: async (_event, { predicate }) => {
      if (!view.opens) return never();
      const response = await open();
      return predicate(response) ? response : never();
    },
  };
  const roles = { link: /view/i, button: /download/i };
  const row = {
    waitFor: () => Promise.resolve(),
    getByRole: (role, options) => ({
      click: () => (String(options.name) === String(roles[role]) ? Promise.resolve() : never()),
      getAttribute: () => Promise.resolve(view.href),
    }),
  };
  return {
    left: () => routes.size,
    shown: () => shown,
    url: () => `${base}/en/member/documents`,
    context: () => context,
    waitForEvent: event => {
      if (event === 'popup') return view.opens ? Promise.resolve(popup) : never();
      return view.downloads === false ? never() : Promise.resolve(download);
    },
    locator: selector => {
      assert.equal(selector, DOCUMENT_ROW_SELECTOR);
      return {
        filter: ({ hasText }) => {
          assert.equal(hasText, name);
          return row;
        },
      };
    },
  };
}

test('proves both ways to the stored document', async () => {
  const page = documentsPage();
  const result = await proveMemberDocumentActions(page, uploaded);
  assert.deepEqual(result.signatures, []);
  assert.equal(result.evidence.length, 2);
  assert.match(result.evidence[1], /document=document-1 /);
  // The browser was shown the very answer that was checked, and nothing stays on the way.
  assert.equal(String(page.shown().body), content);
  assert.equal(page.left(), 0);
});

for (const [label, fault, action] of [
  ['the view link opens nothing', { opens: false }, 'VIEW'],
  ['the view answers with an error', { status: 500 }, 'VIEW'],
  ['the view shows the not-found page', { notFound: true }, 'VIEW'],
  ['the view answers with another type', { headers: { 'content-type': 'text/html' } }, 'VIEW'],
  ['the view answers with nothing in it', { body: '' }, 'VIEW'],
  ['the view answers with the bytes of another document', { body: foreign }, 'VIEW'],
  ['the view answers with a part of the document', { body: content.slice(0, -1) }, 'VIEW'],
  ['the view answers with a page named PDF', { body: '<p>login</p>' }, 'VIEW'],
  ['the view opens another document', { answers: inlineOf('document-2') }, 'VIEW'],
  ['the view link names no document', { href: '/member/documents' }, 'VIEW'],
  ['the download never starts', { downloads: false }, 'DOWNLOAD'],
  ['the download has another name', { fileName: 'other.pdf' }, 'DOWNLOAD'],
  ['the downloaded file is empty', { file: '/dev/null' }, 'DOWNLOAD'],
  ['the downloaded file is another', { file: file('foreign.pdf', foreign) }, 'DOWNLOAD'],
]) {
  test(`is red alone when ${label}`, async () => {
    const page = documentsPage(fault);
    const { signatures } = await proveMemberDocumentActions(page, uploaded);
    assert.equal(signatures.length, 1);
    assert.match(signatures[0], new RegExp(`^P1\\.2_${action}_FAILED `));
    assert.equal(page.left(), 0);
  });
}
