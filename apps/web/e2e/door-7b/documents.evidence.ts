import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { routes } from '../routes';
import { expect, test } from './door.fixture';

async function readDocument(page: Page, path: string) {
  return page.evaluate(async path => {
    const response = await fetch(path, { redirect: 'manual' });
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      bytes: Array.from(new Uint8Array(await response.arrayBuffer())),
    };
  }, path);
}

function uploadEvidence(page: Page, claimId: string, name: string, pdf: Buffer) {
  // The existing multipart handler keeps browser traffic on the door and writes real bytes.
  return page.evaluate(
    async ({ claimId, name, bytes }) => {
      const form = new FormData();
      form.set('claimId', claimId);
      form.set('category', 'evidence');
      form.set('locale', 'sq');
      form.set('aiExtractionConsentGranted', 'false');
      form.set('file', new File([new Uint8Array(bytes)], name, { type: 'application/pdf' }));
      const response = await fetch('/api/claims/evidence-upload', {
        method: 'POST',
        body: form,
        redirect: 'manual',
      });
      const payload: unknown = await response.json();
      return { status: response.status, payload };
    },
    { claimId, name, bytes: Array.from(pdf) }
  );
}

test('member evidence reaches assigned staff and both document GETs enforce access', async ({
  openDoor,
}) => {
  const [
    { and, claimDocuments, db, E2E_CASE_FIXTURES, eq },
    { hasConfiguredSupabaseStorage },
    { pdf },
  ] = await Promise.all([
    import('@interdomestik/database'),
    import('../../src/lib/storage/storage-credentials'),
    import('../fixtures/one-door-upload.fixture'),
  ]);
  const storage = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const localStorage = storage && URL.canParse(storage) ? new URL(storage) : null;
  if (
    !hasConfiguredSupabaseStorage() ||
    !localStorage ||
    !['localhost', '127.0.0.1', '[::1]'].includes(localStorage.hostname) ||
    !['http:', 'https:'].includes(localStorage.protocol)
  ) {
    throw new Error('Evidence requires real storage on the isolated loopback stack');
  }

  const anchor = E2E_CASE_FIXTURES.KS_ANCHOR;
  const member = await openDoor();
  const owner = await member.login('KS_MEMBER', 'sq');
  const memberPath = routes.memberClaimDetail(anchor.id, 'sq');
  await member.visit(memberPath, 'member-claim-progress-summary');
  const name = `wp19-evidence-${randomUUID()}.pdf`;
  const upload = await uploadEvidence(member.page, anchor.id, name, pdf);
  expect(upload.status).toBe(200);
  const document = await db.query.claimDocuments.findFirst({
    where: and(eq(claimDocuments.claimId, anchor.id), eq(claimDocuments.name, name)),
  });
  if (!document) throw new Error('The uploaded evidence has no document row');
  expect(upload.payload).toMatchObject({ success: true, fileId: document.id });
  expect(document).toMatchObject({
    tenantId: anchor.tenantId,
    claimId: anchor.id,
    uploadedBy: owner.id,
    fileSize: pdf.length,
    fileType: 'application/pdf',
    category: 'evidence',
  });

  await member.visit(memberPath, 'member-claim-progress-summary');
  const memberRow = member.page
    .getByTestId('ops-documents-panel')
    .filter({ visible: true })
    .getByTestId('ops-document-row')
    .filter({ hasText: name });
  await expect(memberRow).toBeVisible();
  const staff = await openDoor();
  await staff.login('KS_STAFF', 'sq');
  await staff.visit(routes.staffClaimDetail(anchor.id, 'sq'), 'staff-claim-detail-ready');
  const staffRow = staff.page
    .getByTestId('staff-claim-documents')
    .getByTestId('ops-document-row')
    .filter({ hasText: name });
  await expect(staffRow).toBeVisible();

  const metadataPath = `/api/documents/${encodeURIComponent(document.id)}`;
  const downloadPath = `${metadataPath}/download`;
  await expect(staffRow.getByRole('link', { name: 'Shkarko', exact: true })).toHaveAttribute(
    'href',
    downloadPath
  );

  for (const allowed of [member, staff]) {
    const metadata = await readDocument(allowed.page, metadataPath);
    expect(metadata.status).toBe(200);
    expect(metadata.headers['cache-control']).toContain('no-store');
    expect(metadata.headers['referrer-policy']).toBe('no-referrer');
    const {
      url,
      name: receivedName,
      size,
      type,
      expiresIn,
    } = JSON.parse(Buffer.from(metadata.bytes).toString('utf8'));
    expect({ name: receivedName, size, type, expiresIn }).toEqual({
      name,
      size: pdf.length,
      type: 'application/pdf',
      expiresIn: 300,
    });
    // The signed URL is a credential. Inspect its shape without printing or opening it.
    const signed = typeof url === 'string' && URL.canParse(url) ? new URL(url) : null;
    const objectPath = [document.bucket, ...document.filePath.split('/')]
      .map(encodeURIComponent)
      .join('/');
    expect(
      signed?.origin === localStorage.origin &&
        signed.pathname === `/storage/v1/object/sign/${objectPath}` &&
        Boolean(signed.searchParams.get('token'))
    ).toBe(true);

    for (const disposition of ['attachment', 'inline']) {
      const path = disposition === 'inline' ? `${downloadPath}?disposition=inline` : downloadPath;
      const file = await readDocument(allowed.page, path);
      expect(file.status).toBe(200);
      expect(file.headers['content-type']).toBe('application/pdf');
      expect(file.headers['content-disposition']).toContain(disposition);
      expect(file.headers['cache-control']).toBe('private, no-store');
      expect(Buffer.from(file.bytes)).toEqual(pdf);
    }
  }

  for (const target of [E2E_CASE_FIXTURES.KS_OTHER_MEMBER, E2E_CASE_FIXTURES.MK_FOREIGN_TENANT]) {
    const deniedName = `wp19-refused-${randomUUID()}.pdf`;
    const denied = await uploadEvidence(member.page, target.id, deniedName, pdf);
    expect(denied.status).toBe(404);
    expect(denied.payload).toEqual({ error: 'Claim not found' });
    expect(
      await db.query.claimDocuments.findFirst({
        where: and(eq(claimDocuments.claimId, target.id), eq(claimDocuments.name, deniedName)),
      })
    ).toBeUndefined();
  }

  const controls = [
    ['KS_MEMBER_A2', 'sq'],
    ['MK_MEMBER', 'mk'],
    ['KS_BRANCH_MANAGER', 'sq'],
  ] as const;
  for (const [actor, locale] of controls) {
    const denied = await openDoor();
    await denied.login(actor, locale);
    for (const path of [metadataPath, downloadPath, `${downloadPath}?disposition=inline`]) {
      const response = await readDocument(denied.page, path);
      expect([403, 404], `${actor} must be refused by the document handler`).toContain(
        response.status
      );
      const body = Buffer.from(response.bytes).toString('utf8');
      expect(
        body.includes(name) || body.includes('/storage/v1/object/') || body.includes('/download')
      ).toBe(false);
      expect(response.headers['content-disposition']).toBeUndefined();
    }
  }
});
