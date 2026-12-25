import { claimDocuments, claims } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { and, desc, eq } from 'drizzle-orm';
import 'server-only';

export type MemberDocumentCase = Readonly<{
  id: string;
  title: string | null;
  documents: readonly Readonly<{
    id: string;
    name: string;
    /** The stored time; null where none is stored. */
    storedAt: string | null;
    /** True only for a document this member sent. */
    sentByMember: boolean;
  }>[];
}>;

/**
 * The member's own cases with their documents, the newest first. Member and tenant come from the
 * session's authority only; a failed read throws.
 */
export async function getMemberDocuments(
  authority: TenantAuthority
): Promise<MemberDocumentCase[]> {
  const { tenantId, principal } = readTenantAuthority(authority);
  if (!principal) throw new Error('Member documents need the authority of a session');
  const own = and(eq(claims.userId, principal.userId), eq(claims.tenantId, tenantId));
  const [cases, documents] = await withTenantAuthority(
    authority,
    async tx =>
      [
        await tx
          .select({ id: claims.id, title: claims.title })
          .from(claims)
          .where(own)
          .orderBy(desc(claims.createdAt)),
        await tx
          .select({
            id: claimDocuments.id,
            name: claimDocuments.name,
            claimId: claimDocuments.claimId,
            createdAt: claimDocuments.createdAt,
            uploadedBy: claimDocuments.uploadedBy,
          })
          .from(claimDocuments)
          .innerJoin(claims, eq(claimDocuments.claimId, claims.id))
          .where(and(own, eq(claimDocuments.tenantId, tenantId)))
          .orderBy(desc(claimDocuments.createdAt)),
      ] as const
  );

  return cases.map(({ id, title }) => ({
    id,
    title,
    documents: documents
      .filter(document => document.claimId === id)
      .map(document => ({
        id: document.id,
        name: document.name,
        storedAt: document.createdAt?.toISOString() ?? null,
        sentByMember: document.uploadedBy === principal.userId,
      })),
  }));
}
