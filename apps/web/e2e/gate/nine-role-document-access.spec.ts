import { E2E_DOCUMENT_FIXTURES, E2E_RUNTIME_ROLES, E2E_USERS } from '@interdomestik/database';
import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
  type TestInfo,
} from '@playwright/test';
import { getProjectUrlInfo } from '../fixtures/auth.project';
import {
  catalogueDelivery,
  LOCAL_CONFIGURED_STORAGE_SKIP,
  readSignedObject,
  requireUntracedSignedLane,
} from './catalogue-delivery';
import { isKsGateProject, isMkGateProject } from './gate-project-identity';
import { requireSeededHost, signInAs } from './nine-role-actor';
import {
  isLocalOfficeHttpUrl,
  withMkOfficeDocument,
  type OfficeDocument,
} from './office-mk-document.fixture';
import {
  DOCUMENT_KEYS,
  KS_DOCUMENT_CASES,
  MK_DOCUMENT_CASES,
  type DocumentActorCases,
} from './nine-role-document-access.cases';
import { getRespectingRateLimit } from './rate-limit-aware-get';

// Metadata can contain an expiring storage credential. Keep it out of retained traces.
test.use({ trace: 'off' });

/** All three document reads use the same error-only response for authenticated denials. */
const DENIAL_MESSAGES: Readonly<Record<number, string | undefined>> = {
  403: 'Forbidden',
  404: 'Document not found',
};
const CONCEALED = { 404: 'Document not found' };

async function expectDenial(response: APIResponse, label: string, messages = DENIAL_MESSAGES) {
  const status = response.status();
  const message = messages[status];
  expect(message !== undefined, `${label} returned status ${status}`).toBe(true);
  const body: unknown = await response.json().catch(() => null);
  const errorOnly =
    body !== null &&
    typeof body === 'object' &&
    Object.keys(body).length === 1 &&
    Object.hasOwn(body, 'error') &&
    (body as { error: unknown }).error === message;
  // Compare booleans so a failing assertion cannot print leaked fields, links or bytes.
  expect(errorOnly, `${label} contains only the documented denial`).toBe(true);
  const headers = response.headers();
  expect(!headers.location && !headers['content-disposition'], label).toBe(true);
}

/** Metadata names the document and hands out the URL its delivery mode serves bytes from. */
async function expectAllowedMetadata(
  metadata: APIResponse,
  document: OfficeDocument,
  label: string,
  expectedBytes?: Buffer
) {
  expect(metadata.status(), label).toBe(200);
  const body = (await metadata.json()) as { url?: unknown; name?: unknown; delivery?: unknown };
  expect(body.name === document.name, `${label} has the expected document name`).toBe(true);
  if (catalogueDelivery() === 'authenticated-proxy') {
    expect(body.url === `/api/documents/${encodeURIComponent(document.id)}/download`, label).toBe(
      true
    );
    expect(body.delivery === 'authenticated-proxy', label).toBe(true);
    return;
  }
  // The signed URL is a live credential: booleans and numbers only, read outside Playwright.
  const signed = typeof body.url === 'string' && URL.canParse(body.url) ? new URL(body.url) : null;
  expect(body.delivery === undefined, `${label} delivery`).toBe(true);
  const approved = document.signedObject;
  const signedPrefix = `/storage/v1/object/sign/${document.bucket}/`;
  const valid =
    signed !== null &&
    !signed.username &&
    !signed.password &&
    !signed.hash &&
    (approved
      ? signed.origin === approved.origin && signed.pathname === approved.pathname
      : signed.protocol === 'https:' && signed.pathname.startsWith(signedPrefix));
  expect(valid, `${label} signed URL names the approved object`).toBe(true);
  if (!valid) return;
  const stored = await readSignedObject(
    signed.href,
    `${label} signed URL bytes`,
    fetch,
    expectedBytes
  );
  expect(stored.status, `${label} signed URL bytes`).toBe(200);
  if (expectedBytes) {
    expect(stored.matchesExpectedBytes, `${label} signed URL serves the expected bytes`).toBe(true);
  } else {
    expect(stored.byteLength, `${label} signed URL bytes`).toBeGreaterThan(0);
  }
}

async function expectDocumentAccess(
  request: APIRequestContext,
  info: TestInfo,
  document: OfficeDocument,
  allowed: boolean,
  expectedBytes?: Buffer,
  denialMessages = DENIAL_MESSAGES
) {
  const { origin } = getProjectUrlInfo(info, null);
  const base = `${origin}/api/documents/${encodeURIComponent(document.id)}`;
  const label = `${document.id} ${allowed ? 'allowed' : 'denied'}`;
  const read = (url: string) => getRespectingRateLimit(request, info, url, { maxRedirects: 0 });

  const metadata = await read(base);
  const download = await read(`${base}/download`);
  const preview = await read(`${base}/download?disposition=inline`);

  if (allowed) {
    await expectAllowedMetadata(metadata, document, label, expectedBytes);
    expect(download.status(), label).toBe(200);
    const downloaded = await download.body();
    expect(preview.status(), label).toBe(200);
    expect(preview.headers()['content-disposition']?.startsWith('inline'), label).toBe(true);
    const previewed = await preview.body();
    if (expectedBytes) {
      expect(downloaded.equals(expectedBytes), label).toBe(true);
      expect(previewed.equals(expectedBytes), label).toBe(true);
    } else {
      expect(downloaded.byteLength, label).toBeGreaterThan(0);
      expect(previewed.byteLength, label).toBeGreaterThan(0);
    }
    return;
  }
  await expectDenial(metadata, `${label} metadata`, denialMessages);
  await expectDenial(download, `${label} download`, denialMessages);
  await expectDenial(preview, `${label} preview`, denialMessages);
}

function describeActors(project: (name: string) => boolean, cases: readonly DocumentActorCases[]) {
  cases.forEach(({ actor, allowed }, index) => {
    test(`${actor} reads exactly its catalogue documents`, async ({ page }, info) => {
      // Intentional and local only: the external staging journey never takes this skip.
      test.skip(catalogueDelivery() === 'unavailable', LOCAL_CONFIGURED_STORAGE_SKIP);
      requireSeededHost(info, project, 90_000);
      // Before any request: a trace would record the signed URL in the metadata body.
      requireUntracedSignedLane(info.project.use.trace);
      await signInAs(page, info, actor, `10.0.71.${index + 1}`);
      const denialMessages = E2E_USERS[actor].dbRole === 'agent' ? CONCEALED : DENIAL_MESSAGES;
      for (const key of DOCUMENT_KEYS) {
        await expectDocumentAccess(
          page.request,
          info,
          E2E_DOCUMENT_FIXTURES[key],
          allowed.includes(key),
          undefined,
          denialMessages
        );
      }
    });
  });
}

test.describe('nine-role document access matrix', () => {
  describeActors(isKsGateProject, KS_DOCUMENT_CASES);
  describeActors(isMkGateProject, MK_DOCUMENT_CASES);

  test('requires a session for document metadata, download and preview', async ({
    playwright,
  }, info) => {
    requireSeededHost(info, isKsGateProject, 90_000);
    const { origin } = getProjectUrlInfo(info, null);
    const id = encodeURIComponent(E2E_DOCUMENT_FIXTURES.KS_ANCHOR.id);
    const base = `${origin}/api/documents/${id}`;
    const anonymous = await playwright.request.newContext({
      extraHTTPHeaders: info.project.use.extraHTTPHeaders,
      storageState: { cookies: [], origins: [] },
    });
    try {
      expect((await anonymous.storageState()).cookies).toHaveLength(0);
      for (const path of [base, `${base}/download`, `${base}/download?disposition=inline`]) {
        const response = await getRespectingRateLimit(anonymous, info, path, { maxRedirects: 0 });
        await expectDenial(response, 'anonymous document read', { 401: 'Unauthorized' });
      }
    } finally {
      await anonymous.dispose();
    }
  });

  test.describe('isolated MK office evidence', () => {
    test('MK assigned staff can read evidence while agents receive the unknown-document response', async ({
      page,
    }, info) => {
      requireSeededHost(info, isMkGateProject, 90_000);
      requireUntracedSignedLane(info.project.use.trace);
      const { origin } = getProjectUrlInfo(info, null);
      info.skip(!isLocalOfficeHttpUrl(origin), 'Hosted checks read only pre-provisioned fixtures');
      await withMkOfficeDocument(
        origin,
        catalogueDelivery() !== 'authenticated-proxy',
        async (document, bytes, deactivate) => {
          await signInAs(page, info, 'MK_STAFF', '10.0.76.11');
          await expectDocumentAccess(page.request, info, document, true, bytes);
          await expectDocumentAccess(page.request, info, E2E_DOCUMENT_FIXTURES.KS_ANCHOR, false);

          await signInAs(page, info, 'MK_STAFF_2', '10.0.76.12');
          await expectDocumentAccess(page.request, info, document, false, bytes);

          await signInAs(page, info, 'MK_AGENT', '10.0.76.13');
          await expectDocumentAccess(page.request, info, document, false, undefined, CONCEALED);
          await expectDocumentAccess(
            page.request,
            info,
            E2E_DOCUMENT_FIXTURES.KS_ANCHOR,
            false,
            undefined,
            CONCEALED
          );
          await expectDocumentAccess(
            page.request,
            info,
            { ...document, id: 'dr-missing-office-document' },
            false,
            undefined,
            CONCEALED
          );
          await deactivate();
          await expectDocumentAccess(page.request, info, document, false, undefined, CONCEALED);
        }
      );
    });
  });

  test('covers each of the nine runtime roles with a seeded actor', () => {
    const roles = [...KS_DOCUMENT_CASES, ...MK_DOCUMENT_CASES].map(
      row => E2E_USERS[row.actor].dbRole
    );
    expect(new Set(roles)).toEqual(new Set(E2E_RUNTIME_ROLES));
  });
});
