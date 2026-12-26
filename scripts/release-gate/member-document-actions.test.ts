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

/** A page of its own; the browser announces it only after its first answer. */
function openedPage(notFound) {
  const frame = {};
  return {
    announced: false,
    mainFrame: () => frame,
    getByTestId: () => ({ isVisible: () => Promise.resolve(notFound) }),
    close: () => Promise.resolve(),
  };
}

/** The rebuilt row: a list item with one link (View) and one button (Download). */
function documentsPage(fault = {}) {
  const view = {
    status: 200,
    headers,
    body: content,
    href: inlineOf('document-1'),
    notFound: false,
    opens: true,
    // Requests of others: before the page of the link, while it waits for its answer, after it.
    before: [],
    during: [],
    after: [],
    ...fault,
  };
  let address = view.href;
  const asked = [];
  const routes = new Set();
  const waiting = new Set();
  const seen = [];
  let shown;
  const offer = (event, value) => {
    const listeners = [...waiting].filter(listener => listener.event === event);
    seen.push(...listeners.map(listener => listener.take(value)));
  };
  /** Waits for an event as the browser does: the first one that the predicate takes. */
  const waitFor = (event, { predicate = () => true } = {}) =>
    new Promise((resolve, reject) => {
      const take = async value => {
        if (!value) reject(new Error(`Timeout 8000ms exceeded for ${event}`));
        else if (await predicate(value)) resolve(value);
      };
      waiting.add({ event, take });
    });
  const own = openedPage(view.notFound);
  const download = {
    suggestedFilename: () => view.fileName ?? name,
    path: () => Promise.resolve(view.file ?? uploaded),
  };
  // Every request goes to the server through whatever stands on the way.
  const send = async ({ url, by, navigation = true, during = [], ...given }) => {
    const reply = { status: 200, headers, body: content, ...given };
    const request = {
      isNavigationRequest: () => navigation,
      frame: () => {
        // As in the browser: the first request of a new page has no frame until it is announced.
        if (!by || by.announced === false)
          throw new Error('Frame for this navigation request is not available');
        return by.mainFrame();
      },
    };
    const answer = {
      status: () => reply.status,
      headers: () => reply.headers,
      body: () => Promise.resolve(Buffer.from(reply.body)),
    };
    const fetch = async (options = {}) => {
      if (by === own) asked.push(options.url ?? url);
      for (const other of during) await send(other);
      if (reply.breaks) throw new Error('socket');
      return answer;
    };
    const [handler] = [...routes].filter(route => route.matches(new URL(url)));
    await handler?.run({
      request: () => request,
      fallback: () => Promise.resolve(),
      fetch,
      fulfill: value => {
        if (by === own) shown = value;
        return Promise.resolve();
      },
      abort: () => Promise.resolve(),
    });
    if (!reply.breaks) offer('response', { url: () => url, request: () => request, ...answer });
    if (by?.announced === false) {
      by.announced = true;
      offer('popup', by);
    }
  };
  const openPage = async () => {
    for (const other of view.before) await send(other);
    const { status, body, breaks, during } = view;
    const url = new URL(view.answers ?? address, base).href;
    await send({ url, by: own, status, headers: view.headers, body, breaks, during });
    if (view.twice) await send({ url, by: openedPage(false) });
    for (const other of view.after) await send(other);
    await Promise.all(seen);
    offer('response', null);
    offer('popup', null);
  };
  const context = {
    route: (matches, run) => Promise.resolve(routes.add({ matches, run })),
    unroute: (_matches, run) => {
      for (const route of routes) if (route.run === run) routes.delete(route);
      return Promise.resolve();
    },
    waitForEvent: waitFor,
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
      evaluate: (change, value) => {
        change({ setAttribute: (_name, next) => (address = next) }, value);
        return Promise.resolve();
      },
    }),
  };
  return {
    left: () => routes.size,
    asked: () => asked,
    link: () => address,
    shown: () => shown,
    url: () => `${base}/en/member/documents`,
    context: () => context,
    waitForEvent: (event, options) => {
      if (event === 'popup') return view.opens ? waitFor(event, options) : never();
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
  // The mark of the click is gone before the server is asked, and from the link afterwards.
  assert.deepEqual(page.asked(), [`${base}${inlineOf('document-1')}`]);
  assert.equal(page.link(), inlineOf('document-1'));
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
  ['the click opens the document twice', { twice: true }, 'VIEW'],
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

// The answer of the clicked page alone counts: no other one replaces it, whenever it comes.
const url = `${base}${inlineOf('document-1')}`;
const frame = { mainFrame: () => ({}) };
const others = [
  ['another host', () => ({ url: `https://other.test${inlineOf('document-1')}`, by: frame })],
  ['another page opened by this one', () => ({ url, by: openedPage(false) })],
  ['a frame of this page', () => ({ url, by: frame })],
  ['a page whose frame is unknown', () => ({ url })],
  ['a read of the documents page', () => ({ url, navigation: false, by: frame })],
];
const prove = async fault => {
  const page = documentsPage(fault);
  const { signatures } = await proveMemberDocumentActions(page, uploaded, base);
  assert.equal(page.left(), 0);
  return { page, signatures };
};
const failed = message => [`P1.2_VIEW_FAILED file=${name} message=${message}`];
for (const [label, other] of others) {
  for (const when of ['before', 'during', 'after']) {
    test(`a right answer to ${label} ${when} it does not cover the error of the view`, async () => {
      const { signatures } = await prove({ status: 500, body: '', [when]: [other()] });
      assert.deepEqual(signatures, failed('status 500'));
    });

    test(`an error to ${label} ${when} it does not spoil the view`, async () => {
      for (const error of [{ status: 500, body: '' }, { breaks: true }]) {
        const { page, signatures } = await prove({ [when]: [{ ...other(), ...error }] });
        assert.deepEqual(signatures, []);
        assert.equal(String(page.shown().body), content);
      }
    });

    test(`a break of ${label} ${when} it does not change the reason`, async () => {
      const fault = { status: 404, notFound: true, [when]: [{ ...other(), breaks: true }] };
      assert.deepEqual((await prove(fault)).signatures, failed('not-found page'));
    });
  }
}
