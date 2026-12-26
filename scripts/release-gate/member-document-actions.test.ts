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
  const opened = {
    announced: false,
    mainFrame: () => frame,
    getByTestId: () => ({ isVisible: () => Promise.resolve(notFound) }),
    close: () => Promise.resolve(),
  };
  const frame = { page: () => opened };
  return opened;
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
    // Requests of others: before the page of the link, while it waits for its answer, after it,
    // and once its answer has been judged.
    before: [],
    during: [],
    after: [],
    late: [],
    ...fault,
  };
  const routes = new Set();
  const waiting = new Set();
  const seen = [];
  let shown;
  const offer = (event, value) => {
    const listeners = [...waiting].filter(listener => listener.event === event);
    seen.push(...listeners.map(listener => listener.take(value)));
  };
  const giveUp = event => {
    for (const listener of waiting) if (listener.event === event) listener.end?.();
  };
  /** Waits for an event as the browser does: the first one that the predicate takes. */
  const waitFor = (event, { predicate = () => true } = {}) =>
    new Promise((resolve, reject) => {
      // A predicate that fails ends the wait, as in Playwright.
      const ask = value => new Promise(done => done(predicate(value)));
      const take = value => ask(value).then(taken => taken && resolve(value), reject);
      const end = () => reject(new Error(`Timeout 8000ms exceeded for ${event}`));
      waiting.add({ event, take, end });
    });
  const own = openedPage(view.notFound);
  const download = {
    suggestedFilename: () => view.fileName ?? name,
    path: () => Promise.resolve(view.file ?? uploaded),
  };
  // Every request goes to the server through whatever stands on the way.
  const send = async ({ url, by, navigation = true, during = [], from = null, ...given }) => {
    const reply = { status: 200, headers, body: content, ...given };
    const request = {
      isNavigationRequest: () => navigation,
      redirectedFrom: () => from,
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
    const fetch = async () => {
      for (const other of during) await send(other);
      if (reply.breaks) throw new Error('socket');
      return answer;
    };
    offer('request', request);
    if (reply.unanswered) {
      for (const other of during) await send(other);
      return;
    }
    const [handler] = [...routes].filter(route => route.matches(new URL(url)));
    // Without a handler the browser asks the server itself.
    if (!handler) await fetch().catch(() => {});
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
      offer('page', by);
      offer('popup', by);
    }
  };
  const openPage = async () => {
    for (const other of view.before) await send(other);
    const { status, body, breaks, during, unanswered } = view;
    const reply = { status, headers: view.headers, body, breaks, unanswered };
    const url = new URL(view.answers ?? view.href, base).href;
    await send({ url, by: own, during, ...reply });
    for (const other of view.after) await send(other);
    await Promise.all(seen);
    for (const event of ['response', 'page', 'popup']) giveUp(event);
  };
  const context = {
    route: (matches, run) => Promise.resolve(routes.add({ matches, run })),
    unroute: (_matches, run) => {
      for (const route of routes) if (route.run === run) routes.delete(route);
      return Promise.resolve();
    },
    waitForEvent: (event, options) =>
      event === 'page' && !view.opens ? never() : waitFor(event, options),
    on: (event, take) => waiting.add({ event, take }),
    off: (_event, take) => {
      for (const listener of waiting) if (listener.take === take) waiting.delete(listener);
    },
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
    listening: () => [...waiting].filter(({ end }) => !end).length,
    // The quiet time at the end of the proof.
    waitForTimeout: async () => {
      for (const other of view.late) await send(other);
    },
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
  assert.equal(page.listening(), 0);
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

const url = `${base}${inlineOf('document-1')}`;
const wrong = { status: 500, body: '' };
const moments = ['before', 'during', 'after', 'late'];
const prove = async fault => {
  const page = documentsPage(fault);
  const { signatures } = await proveMemberDocumentActions(page, uploaded, base);
  assert.equal(page.left() + page.listening(), 0);
  return signatures;
};
const failed = message => [`P1.2_VIEW_FAILED file=${name} message=${message}`];

// What the documents page itself asks for meanwhile is neither proof nor fault of the view.
const documentsFrame = { page: () => null };
const frame = { mainFrame: () => documentsFrame };
for (const [label, other] of [
  ['another host', { url: `https://other.test${inlineOf('document-1')}`, by: frame }],
  ['a frame of the documents page', { url, by: frame }],
  ['a read of the documents page', { url, navigation: false, by: frame }],
]) {
  for (const when of moments) {
    test(`${label} ${when} it does not change the proof of the view`, async () => {
      assert.deepEqual(await prove({ ...wrong, [when]: [other] }), failed('status 500'));
      for (const error of [wrong, { breaks: true }]) {
        const others = { [when]: [{ ...other, ...error }] };
        assert.deepEqual(await prove(others), []);
        assert.deepEqual(await prove({ notFound: true, ...others }), failed('not-found page'));
      }
    });
  }
}

// Exactly one page may open: the proof never chooses between two.
const elsewhere = { answers: inlineOf('document-2'), ...wrong };
for (const when of moments) {
  test(`is red with its own reason when another page opens ${when} it`, async () => {
    for (const answer of [{}, wrong, { breaks: true }, { unanswered: true }]) {
      for (const own of [{}, wrong, elsewhere, { breaks: true }, { unanswered: true }]) {
        for (const target of [url, `https://other.test/`]) {
          const other = { url: target, by: openedPage(false), ...answer };
          const signatures = await prove({ ...own, [when]: [other] });
          assert.deepEqual(signatures, failed('another page opened during the proof'));
        }
      }
    }
  });
}

test('keeps the reason of the browser when the only page is never answered', async () => {
  const timeout = /^P1\.2_VIEW_FAILED file=\S+ message=Timeout 8000ms exceeded/;
  // The next step of a redirect has no page yet either, but it is no page of its own.
  const step = { url: `${base}/login`, from: {}, unanswered: true };
  for (const others of [{}, { during: [step] }, { after: [step] }]) {
    const [signature, ...more] = await prove({ unanswered: true, ...others });
    assert.match(signature, timeout);
    assert.deepEqual(more, []);
  }
});

test('names an opened page with another address', async () => {
  assert.deepEqual(await prove(elsewhere), failed('the opened page has another address'));
});
