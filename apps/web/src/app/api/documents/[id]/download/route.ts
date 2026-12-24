import { logAuditEvent } from '@/lib/audit';
import { db } from '@/lib/db.server';
import { withMemberAcceptance } from '@/lib/privacy/require-member-acceptance';
import { SIGNED_URL_REFERRER_POLICY } from '@/lib/storage/signed-url-exposure';
import * as Sentry from '@sentry/nextjs';
import { NextResponse } from 'next/server';
import {
  DOCUMENT_ACCESS_STATUS_BY_CODE,
  buildContentDispositionHeader,
  downloadStorageFileCore,
  getDocumentAccessCore,
  logAllowedDocumentAccess,
  logDeniedDocumentAccess,
} from '../../_core';
import { createDocumentDownloadStorageService } from '../../storage-service.server';

const storageService = createDocumentDownloadStorageService();

type RouteContext = { params: Promise<{ id: string }> };

// The wrapper limits the rate and resolves the session with its tenant authority once. A member who
// has not accepted the current legal documents is refused before any document is looked up.
export const GET = withMemberAcceptance(
  async ({ authority, session }, request, { params }: RouteContext) => {
    const { id } = await params;

    Sentry.setTag('slo_alert', 'd07.document.download');

    // Audit logs are tenant-scoped. Session should carry tenantId (via shared-auth).
    const tenantId = (session.user as { tenantId?: string | null }).tenantId ?? null;

    const url = new URL(request.url);
    const dispositionParam = url.searchParams.get('disposition');
    const disposition: 'inline' | 'attachment' =
      dispositionParam === 'inline' ? 'inline' : 'attachment';

    const access = await getDocumentAccessCore({
      authority,
      session,
      documentId: id,
      mode: 'download',
      disposition,
      deps: { db, storage: storageService },
    });

    if (!access.ok) {
      await logDeniedDocumentAccess({
        access,
        documentId: id,
        headers: request.headers,
        logAuditEvent,
        session,
        tenantId,
      });

      return NextResponse.json(
        { error: access.message },
        { status: DOCUMENT_ACCESS_STATUS_BY_CODE[access.code] || 500 }
      );
    }

    await logAllowedDocumentAccess({
      access,
      headers: request.headers,
      logAuditEvent,
      session,
      tenantId,
    });

    const file = await downloadStorageFileCore({
      bucket: access.document.bucket,
      filePath: access.document.filePath,
      family: access.storageFamily,
      deps: { db, storage: storageService },
      tenantId: access.tenantId,
    });

    if (!file.ok) {
      // DEV DX: Return dummy content if missing
      if (process.env.NODE_ENV === 'development' && id.startsWith('pack_')) {
        return new Response('Dummy Seed Content for Development', {
          status: 200,
          headers: {
            'Content-Type': 'text/plain',
            'Content-Disposition': `${disposition}; filename="dummy_seed.txt"`,
            'Cache-Control': 'private, no-store',
            'Referrer-Policy': SIGNED_URL_REFERRER_POLICY,
          },
        });
      }

      console.error('Failed to download document from storage');
      return NextResponse.json({ error: 'Failed to download document' }, { status: 500 });
    }

    const filename = access.document.name || 'document';

    const body: BodyInit = file.data;

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': access.document.fileType || 'application/octet-stream',
        'Content-Disposition': buildContentDispositionHeader({ disposition, filename }),
        'Cache-Control': 'private, no-store',
        'Referrer-Policy': SIGNED_URL_REFERRER_POLICY,
      },
    });
  },
  {
    rateLimit: {
      name: 'api/documents:download',
      limit: 60,
      windowSeconds: 60,
      productionSensitive: true,
    },
    authenticationRefusal: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
  }
);
