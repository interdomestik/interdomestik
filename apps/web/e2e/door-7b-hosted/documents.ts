import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Page } from '@playwright/test';
import { z } from 'zod';
import { retryAfterSeconds } from '../gate/rate-limit-aware-get';
import { requireProof, type documentRef } from './hosted-origin';

type Ref = z.infer<typeof documentRef>;
export type Expected = 'allow' | 'deny' | 'conceal' | 'stale' | 'anonymous';

export function pdf(label: string) {
  const name = `hosted-7b-${label}.pdf`;
  const buffer = Buffer.from(
    `%PDF-1.4\n% ${name}\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF`
  );
  return {
    name,
    buffer,
    mimeType: 'application/pdf',
    hash: createHash('sha256').update(buffer).digest('hex'),
  };
}

export function paths({ claimId, documentId }: Ref) {
  const base = `/api/documents/${documentId}`;
  const selector = `?source=claim_documents&claimId=${claimId}`;
  return { metadata: base + selector, download: base + '/download' + selector };
}

function fetchDocument(page: Page, path: string) {
  return page.evaluate(async path => {
    const result = await fetch(path, { redirect: 'error', cache: 'no-store' });
    const data = await result.arrayBuffer();
    const body: unknown = result.headers.get('content-type')?.startsWith('application/json')
      ? JSON.parse(new TextDecoder().decode(data))
      : null;
    const hash = await crypto.subtle.digest('SHA-256', data);
    return {
      status: result.status,
      headers: Object.fromEntries(result.headers),
      body,
      sha256: Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join(''),
    };
  }, path);
}

type Reply = Awaited<ReturnType<typeof fetchDocument>>;

async function read(page: Page, path: string, attempt = 0): Promise<Reply> {
  const response = await fetchDocument(page, path);
  if (response.status !== 429 || attempt === 4) return response;
  const seconds = retryAfterSeconds(response.headers['retry-after']);
  requireProof(seconds);
  await delay(1000 * seconds);
  return read(page, path, attempt + 1);
}

export function refused({ status, headers, body }: Reply, expected: Exclude<Expected, 'allow'>) {
  const message = z.strictObject({ error: z.string() }).parse(body).error;
  requireProof(!headers.location && !headers['content-disposition']);
  if (expected === 'anonymous') return requireProof(status === 401 && message === 'Unauthorized');
  if (expected === 'stale')
    return requireProof(status === 403 && message === 'acceptance_required');
  if (expected === 'deny' && status === 403) return requireProof(message === 'Forbidden');
  requireProof(status === 404 && message === 'Document not found');
}

export function delivered({ status, headers, sha256 }: Reply, expectedHash: string) {
  requireProof(status === 200 && sha256 === expectedHash);
  requireProof(
    headers['content-type'] === 'application/pdf' &&
      headers['content-disposition']?.split(';')[0] === 'attachment' &&
      headers['cache-control'] === 'private, no-store' &&
      headers['referrer-policy'] === 'no-referrer' &&
      headers['x-content-type-options'] === 'nosniff'
  );
  const policy = headers['content-security-policy'].split(';').map(d => d.trim());
  for (const directive of [
    'sandbox',
    "default-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ]) {
    requireProof(policy.includes(directive));
  }
}

export async function checkDocument(page: Page, ref: Ref, expected: Expected, label: string) {
  const { metadata, download } = paths(ref);
  const meta = await read(page, metadata);
  const file = pdf(label);
  if (expected === 'allow') {
    requireProof(
      meta.status === 200 &&
        meta.headers['cache-control']?.includes('no-store') &&
        meta.headers['referrer-policy'] === 'no-referrer'
    );
    z.strictObject({
      url: z.literal(download),
      delivery: z.literal('authenticated-proxy'),
      name: z.literal(file.name),
      type: z.literal(file.mimeType),
      size: z.literal(file.buffer.length),
    }).parse(meta.body);
  } else refused(meta, expected);
  async function checkBytes(path: string) {
    const response = await read(page, path);
    if (expected === 'allow') delivered(response, file.hash);
    else refused(response, expected);
  }
  await checkBytes(download);
  await checkBytes(download + '&disposition=inline');
}
