import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {
  DOCUMENT_ROW_SELECTOR,
  proveMemberDocumentActions,
} = require('./member-document-actions.ts');

const name = 'gate-upload-1.pdf';
const inline = 'https://app.example.test/api/documents/document-1/download?disposition=inline';
const headers = {
  'content-type': 'application/pdf',
  'content-disposition': 'inline; filename="x"',
};
const never = () => Promise.reject(new Error('Timeout 8000ms exceeded'));

/** The rebuilt row: a list item with one link (View) and one button (Download). */
function documentsPage(fault = {}) {
  const view = { status: 200, headers, notFound: false, opens: true, ...fault };
  const response = { url: () => inline, status: () => view.status, headers: () => view.headers };
  const popup = {
    getByTestId: () => ({ isVisible: () => Promise.resolve(view.notFound) }),
    close: () => Promise.resolve(),
  };
  const download = {
    suggestedFilename: () => view.fileName ?? name,
    path: () => Promise.resolve(view.file ?? process.execPath),
  };
  const roles = { link: /view/i, button: /download/i };
  const row = {
    waitFor: () => Promise.resolve(),
    getByRole: (role, options) => ({
      click: () => (String(options.name) === String(roles[role]) ? Promise.resolve() : never()),
    }),
  };
  return {
    context: () => ({
      waitForEvent: (_event, { predicate }) =>
        view.opens && predicate(response) ? Promise.resolve(response) : never(),
    }),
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
  const result = await proveMemberDocumentActions(documentsPage(), name);
  assert.deepEqual(result.signatures, []);
  assert.equal(result.evidence.length, 2);
});

for (const [label, fault, action] of [
  ['the view link opens nothing', { opens: false }, 'VIEW'],
  ['the view answers with an error', { status: 500 }, 'VIEW'],
  ['the view shows the not-found page', { notFound: true }, 'VIEW'],
  ['the view answers with another type', { headers: { 'content-type': 'text/html' } }, 'VIEW'],
  ['the download never starts', { downloads: false }, 'DOWNLOAD'],
  ['the download has another name', { fileName: 'other.pdf' }, 'DOWNLOAD'],
  ['the downloaded file is empty', { file: '/dev/null' }, 'DOWNLOAD'],
]) {
  test(`is red alone when ${label}`, async () => {
    const { signatures } = await proveMemberDocumentActions(documentsPage(fault), name);
    assert.equal(signatures.length, 1);
    assert.match(signatures[0], new RegExp(`^P1\\.2_${action}_FAILED `));
  });
}
