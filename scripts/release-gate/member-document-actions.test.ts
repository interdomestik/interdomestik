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
    // Requests of others, and whether they are answered before or after the page of the link.
    before: [],
    after: [],
    ...fault,
  };
  const opened = new URL(view.answers ?? view.href ?? '/', base).href;
  const routes = new Set();
  const waiting = new Set();
  const seen = [];
  let shown;
  let announced = false;
  let announce;
  const opening = new Promise(resolve => (announce = resolve));
  const popupFrame = { of: 'popup' };
  const popup = {
    mainFrame: () => popupFrame,
    getByTestId: () => ({ isVisible: () => Promise.resolve(view.notFound) }),
    close: () => Promise.resolve(),
  };
  const download = {
    suggestedFilename: () => view.fileName ?? name,
    path: () => Promise.resolve(view.file ?? uploaded),
  };
  // Every request goes to the server through whatever stands on the way.
  const send = async asked => {
    const { url, frame, navigation = true, ...given } = asked;
    const reply = { status: 200, headers, body: content, ...given };
    const request = {
      isNavigationRequest: () => navigation,
      frame: () => {
        // As in the browser: the first request of a new page has no frame until it is announced.
        if (!frame || (frame === popupFrame && !announced))
          throw new Error('Frame for this navigation request is not available');
        return frame;
      },
    };
    const answer = {
      status: () => reply.status,
      headers: () => reply.headers,
      body: () => Promise.resolve(Buffer.from(reply.body)),
    };
    const [handler] = [...routes].filter(route => route.matches(new URL(url)));
    await handler?.run({
      request: () => request,
      fallback: () => Promise.resolve(),
      fetch: () => (reply.breaks ? Promise.reject(new Error('socket')) : Promise.resolve(answer)),
      fulfill: value => {
        if (frame === popupFrame) shown = value;
        return Promise.resolve();
      },
      abort: () => Promise.resolve(),
    });
    const response = { url: () => url, request: () => request, ...answer };
    if (!reply.breaks) seen.push(...[...waiting].map(offer => offer(response)));
  };
  const openPage = async () => {
    for (const asked of view.before) await send(asked);
    const { status, body, breaks } = view;
    await send({ url: opened, frame: popupFrame, status, headers: view.headers, body, breaks });
    announced = true;
    announce(popup);
    for (const asked of view.after) await send(asked);
    await Promise.all(seen);
    for (const offer of waiting) offer(null);
  };
  const context = {
    route: (matches, run) => Promise.resolve(routes.add({ matches, run })),
    unroute: (_matches, run) => {
      for (const route of routes) if (route.run === run) routes.delete(route);
      return Promise.resolve();
    },
    waitForEvent: (_event, { predicate }) =>
      new Promise((resolve, reject) => {
        waiting.add(async response => {
          if (!response) reject(new Error('Timeout 8000ms exceeded'));
          else if (await predicate(response)) resolve(response);
        });
      }),
  };
  const roles = { link: /view/i, button: /download/i };
  const row = {
    waitFor: () => Promise.resolve(),
    getByRole: (role, options) => ({
      click: () => {
        if (String(options.name) !== String(roles[role])) return never();
        return role === 'link' && view.opens ? openPage() : Promise.resolve();
      },
      getAttribute: () => Promise.resolve(view.href),
    }),
  };
  return {
    left: () => routes.size,
    shown: () => shown,
    url: () => `${base}/en/member/documents`,
    context: () => context,
    waitForEvent: event => {
      if (event === 'popup') return view.opens ? opening : never();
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
  const result = await proveMemberDocumentActions(page, uploaded, base);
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
  ['the view breaks off', { breaks: true }, 'VIEW'],
  [
    'the view link leads to another site',
    { href: `https://other.test${inlineOf('document-1')}` },
    'VIEW',
  ],
  ['the download never starts', { downloads: false }, 'DOWNLOAD'],
  ['the download has another name', { fileName: 'other.pdf' }, 'DOWNLOAD'],
  ['the downloaded file is empty', { file: '/dev/null' }, 'DOWNLOAD'],
  ['the downloaded file is another', { file: file('foreign.pdf', foreign) }, 'DOWNLOAD'],
]) {
  test(`is red alone when ${label}`, async () => {
    const page = documentsPage(fault);
    const { signatures } = await proveMemberDocumentActions(page, uploaded, base);
    assert.equal(signatures.length, 1);
    assert.match(signatures[0], new RegExp(`^P1\\.2_${action}_FAILED `));
    assert.equal(page.left(), 0);
  });
}

// The answer of the clicked page alone counts: no other one replaces it, before or after it.
const address = `${base}${inlineOf('document-1')}`;
const others = [
  ['another host', { url: `https://other.test${inlineOf('document-1')}`, frame: {} }],
  ['another page of this site', { url: address, frame: {} }],
  ['a page whose frame is unknown', { url: address }],
  ['a read of the documents page', { url: address, navigation: false, frame: {} }],
];
for (const [label, other] of others) {
  for (const when of ['before', 'after']) {
    test(`a right answer to ${label} ${when} it does not cover the error of the view`, async () => {
      const page = documentsPage({ status: 500, body: '', [when]: [other] });
      const { signatures } = await proveMemberDocumentActions(page, uploaded, base);
      assert.deepEqual(signatures, [`P1.2_VIEW_FAILED file=${name} message=status 500`]);
      assert.equal(page.left(), 0);
    });

    test(`an error to ${label} ${when} it does not spoil the view`, async () => {
      const page = documentsPage({ [when]: [{ ...other, status: 500, body: '' }] });
      const { signatures } = await proveMemberDocumentActions(page, uploaded, base);
      assert.deepEqual(signatures, []);
      assert.equal(String(page.shown().body), content);
    });
  }
}
