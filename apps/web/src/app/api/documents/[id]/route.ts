import { logAuditEvent } from '@/lib/audit';
import { db } from '@/lib/db.server';
import { withMemberAcceptance } from '@/lib/privacy/require-member-acceptance';
import { signedUrlResponseInit } from '@/lib/storage/signed-url-exposure';
import { usesDeterministicE2EStorage } from '@/lib/storage/service-role';
import { NextResponse } from 'next/server';
import {
  DOCUMENT_ACCESS_STATUS_BY_CODE,
  createSignedDownloadUrlCore,
  getDocumentAccessCore,
  logAllowedDocumentAccess,
  logDeniedDocumentAccess,
} from '../_core';
import { createDocumentSignedUrlStorageService } from '../storage-service.server';

const storageService = createDocumentSignedUrlStorageService();

type RouteContext = { params: Promise<{ id: string }> };

// The wrapper limits the rate and resolves the session with its tenant authority once. A member who
// has not accepted the current legal documents is refused before any document is looked up.
export const GET = withMemberAcceptance(
  async ({ authority, session }, request, { params }: RouteContext) => {
    const { id } = await params;

    const access = await getDocumentAccessCore({
      authority,
      session,
      documentId: id,
      mode: 'signed_url',
      deps: { db, storage: storageService },
    });

    if (!access.ok) {
      await logDeniedDocumentAccess({
        access,
        documentId: id,
        headers: request.headers,
        logAuditEvent,
        session,
      });

      return NextResponse.json(
        { error: access.message },
        { status: DOCUMENT_ACCESS_STATUS_BY_CODE[access.code] || 500 }
      );
    }

    const useAuthenticatedProxy = usesDeterministicE2EStorage();
    const urlResult = useAuthenticatedProxy
      ? {
          ok: true as const,
          signedUrl: `/api/documents/${encodeURIComponent(id)}/download`,
        }
      : await createSignedDownloadUrlCore({
          bucket: access.document.bucket,
          downloadName: access.document.name || 'document',
          filePath: access.document.filePath,
          expiresInSeconds: 60 * 5,
          family: access.storageFamily,
          deps: { db, storage: storageService },
          tenantId: access.tenantId,
        });

    if (!urlResult.ok) {
      console.error('Failed to create signed download URL');
      return NextResponse.json({ error: 'Failed to generate download URL' }, { status: 500 });
    }

    await logAllowedDocumentAccess({
      access,
      headers: request.headers,
      logAuditEvent,
      session,
    });

    return NextResponse.json(
      {
        url: urlResult.signedUrl,
        name: access.document.name,
        type: access.document.fileType,
        size: access.document.fileSize,
        expiresIn: 300,
        ...(useAuthenticatedProxy ? { delivery: 'authenticated-proxy' } : {}),
      },
      signedUrlResponseInit()
    );
  },
  {
    rateLimit: { name: 'api/documents', limit: 60, windowSeconds: 60, productionSensitive: true },
    authenticationRefusal: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
  }
);
