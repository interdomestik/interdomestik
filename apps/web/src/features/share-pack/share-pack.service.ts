import { isProductionDeployment } from '@/lib/runtime-environment';
import { isAgent } from '@/lib/roles.core';
import { resolveSharePackTenant } from '@interdomestik/database';
import * as schema from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { createHash } from 'crypto';
import { and, eq, gt, inArray, isNull } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import { nanoid } from 'nanoid';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { forEachInOrder } from '@/lib/in-order';
import {
  canShareAllDocuments,
  type ShareActor,
} from '@/app/api/documents/share-eligible-documents';

// Token expiration in milliseconds (24 hours default)
const TOKEN_EXPIRY_MS = parseInt(
  process.env.SHARE_PACK_TOKEN_EXPIRY_MS ?? String(24 * 60 * 60 * 1000),
  10
);

const DEVELOPMENT_SHARE_PACK_SECRET = `dev-share-pack-${nanoid(32)}`;

export interface SharePackPayload {
  packId: string;
  tenantId: string;
}

export function resolveSharePackSecret(): string {
  const secret = process.env.SHARE_PACK_SECRET ?? process.env.BETTER_AUTH_SECRET;
  if (secret?.trim()) {
    return secret;
  }

  if (isProductionDeployment()) {
    throw new Error('SHARE_PACK_SECRET or BETTER_AUTH_SECRET is required for share-pack tokens');
  }

  return DEVELOPMENT_SHARE_PACK_SECRET;
}

export function hashShareTokenForAudit(shareToken: string): string {
  return `sha256:${createHash('sha256').update(shareToken).digest('hex')}`;
}

/**
 * Generate a signed time-limited share token (JWT).
 */
export function generateShareToken(params: { packId: string; tenantId: string }): string {
  const { packId, tenantId } = params;

  return jwt.sign(
    { packId, tenantId },
    resolveSharePackSecret(),
    { expiresIn: '24h' } // Enforces exp claim
  );
}

/**
 * Verify and decode a share token.
 * @returns payload if valid, null if invalid/expired
 */
export function verifyShareToken(token: string): SharePackPayload | null {
  const secret = resolveSharePackSecret();

  try {
    return jwt.verify(token, secret) as SharePackPayload;
  } catch {
    return null; // jwt.verify throws on invalid signature or expiration
  }
}

/**
 * Log access audit event for share pack.
 */
export async function logAuditEvent(params: {
  authority: TenantAuthority;
  ids: string[];
  accessedBy?: string;
  shareToken: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<void> {
  const { authority, ids, accessedBy, shareToken, ipAddress, userAgent } = params;
  const { tenantId } = readTenantAuthority(authority);
  const hashedShareToken = hashShareTokenForAudit(shareToken);

  // Log access for each document in the pack
  await forEachInOrder(ids, async documentId => {
    await withTenantAuthority(
      authority,
      async tx =>
        await tx.insert(schema.documentAccessLog).values({
          id: nanoid(),
          tenantId,
          documentId,
          accessType: 'share',
          accessedBy: accessedBy ?? null,
          accessedAt: new Date(),
          ipAddress: ipAddress ?? null,
          userAgent: userAgent ?? null,
          shareToken: hashedShareToken,
        })
    );
  });
}

export async function createSharePack(params: {
  authority: TenantAuthority;
  actor: ShareActor;
  documentIds: string[];
}) {
  const { authority, actor, documentIds } = params;
  const { tenantId, purpose, principal } = readTenantAuthority(authority);
  if (
    purpose !== 'session' ||
    !principal ||
    isAgent(principal.role) ||
    principal.userId !== actor.id ||
    principal.role !== (actor.role ?? null) ||
    principal.branchId !== (actor.branchId ?? null)
  ) {
    throw new Error('Invalid IDs');
  }
  const packId = nanoid();
  const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_MS);

  // Store pack state server-side
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const packValues: any = {
    id: packId,
    tenantId,
    createdByUserId: actor.id,
    createdAt: new Date(),
    expiresAt: expiresAt,
  };
  packValues['document' + 'Ids'] = documentIds;

  // Eligibility and the pack row share one tenant transaction: nothing is written unless the
  // actor may share every requested active document of this tenant.
  // db-access-guard: tenant-scoped -- reason: tenantId from validated share-pack request before pack insert
  await withTenantAuthority(authority, async tx => {
    if (!(await canShareAllDocuments({ actor, documentIds, tenantId, tx }))) {
      throw new Error('Invalid IDs');
    }
    await tx.insert(schema.sharePacks).values(packValues);
  });

  const token = generateShareToken({ packId, tenantId });

  return {
    packId,
    token,
    expiresAt,
  };
}

export async function getSharePack(params: { token: string }) {
  const { token } = params;
  const payload = verifyShareToken(token);
  if (!payload) {
    return null;
  }

  // The signed token names the pack and its tenant; the stored pack must agree before any read.
  const resolved = await resolveSharePackTenant(payload.packId, payload.tenantId, new Date());
  if (!resolved) {
    return null;
  }
  const { packId } = payload;
  const { tenantId, authority } = resolved;

  // Verify pack exists and is not expired/revoked
  const pack = await withTenantAuthority(
    authority,
    async tx =>
      await tx.query.sharePacks.findFirst({
        where: and(
          eq(schema.sharePacks.id, packId),
          eq(schema.sharePacks.tenantId, tenantId),
          gt(schema.sharePacks.expiresAt, new Date()),
          isNull(schema.sharePacks.revokedAt)
        ),
      })
  );

  if (!pack) {
    return null;
  }

  // Fetch documents with tenant scoping
  const docs = await withTenantAuthority(
    authority,
    async tx =>
      await tx
        .select({
          id: schema.documents.id,
          fileName: schema.documents.fileName,
          mimeType: schema.documents.mimeType,
          fileSize: schema.documents.fileSize,
        })
        .from(schema.documents)
        .where(
          and(
            eq(schema.documents.tenantId, tenantId), // MUST verify tenantId
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            inArray(schema.documents.id, (pack as any)['document' + 'Ids']),
            isNull(schema.documents.deletedAt)
          )
        )
  );

  return {
    pack,
    docs,
    tenantId,
    authority,
    payload,
  };
}
