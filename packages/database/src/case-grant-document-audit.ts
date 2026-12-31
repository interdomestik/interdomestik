import { randomUUID } from 'node:crypto';
import { and, DrizzleQueryError, eq, gt, isNull, ne, or } from 'drizzle-orm';
import { dbAdmin } from './db';
import { caseScopedAccessGrants } from './schema/case-scoped-access-grants';
import { claimDocuments } from './schema/claim-support-tables';
import { documents } from './schema/documents';
import { auditLog } from './schema/notes';
import { readTenantAuthority, type TenantAuthority } from './tenant-authority';

// A document read through a durable case-scoped grant belongs to the case's home tenant, which
// records who read it. The reader holds only its own tenant's authority, so this fixed append writes
// that one audit row into the home tenant after confirming, from the home tenant's own rows, that
// the document belongs to a case the reader holds an active grant for. It grants no read and no
// other write, and the reader never holds an authority for the home tenant.

const CASE_GRANT_DOCUMENT_ACTIONS = new Set([
  'document.view',
  'document.download',
  'document.signed_url_issued',
]);
const CASE_GRANT_DOCUMENT_ENTITY_TYPES = new Set(['claim_document', 'policy_document']);
const MAX_METADATA_BYTES = 2_048;

const CONNECTION_CODES = new Set([
  'CONNECTION_CLOSED',
  'CONNECTION_DESTROYED',
  'CONNECTION_ENDED',
  'CONNECT_TIMEOUT',
  'EADDRNOTAVAIL',
  'EAI_AGAIN',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOENT',
  'ENOTFOUND',
  'EPIPE',
  'ETIMEDOUT',
]);

// PostgreSQL diagnostic codes, including 22P05 from jsonb input. Accepting arbitrary
// five-character strings would let a custom driver error pass data through as a code.
const POSTGRES_CODES = new Set([
  '08000',
  '08001',
  '08003',
  '08004',
  '08006',
  '08007',
  '08P01',
  '22001',
  '22003',
  '22007',
  '22008',
  '22012',
  '22023',
  '22P02',
  '22P05',
  '23000',
  '23502',
  '23503',
  '23505',
  '23514',
  '23P01',
  '25000',
  '25006',
  '25P02',
  '28000',
  '28P01',
  '40001',
  '40P01',
  '42501',
  '42601',
  '42703',
  '42704',
  '42804',
  '42883',
  '42P01',
  '53000',
  '53100',
  '53200',
  '53300',
  '53400',
  '55P03',
  '57014',
  '57P01',
  '57P02',
  '57P03',
  'P0001',
  'P0002',
  'P0003',
  'P0004',
  'XX000',
  'XX001',
  'XX002',
]);

type AuditFailureLabels = { name: string; code?: string };

function auditFailureName(error: object): string {
  if (error instanceof DrizzleQueryError) return 'DrizzleQueryError';
  if (error instanceof TypeError) return 'TypeError';
  if (!(error instanceof Error)) return 'Error';
  // postgres.js copies the wire severity. It survives production class-name minification.
  const severity: unknown = Object.getOwnPropertyDescriptor(error, 'severity')?.value;
  if (severity === 'ERROR' || severity === 'FATAL' || severity === 'PANIC') return 'PostgresError';
  if (
    Object.getPrototypeOf(error)?.constructor.name === 'PostgresError' &&
    Object.getOwnPropertyDescriptor(error, 'name')?.value === 'PostgresError'
  ) {
    return 'PostgresError';
  }
  return 'Error';
}

function auditFailureLabels(thrown: unknown): AuditFailureLabels {
  let current = thrown;
  let name = 'Error';
  // Drizzle wraps the driver error. Bound traversal and ignore accessor properties.
  for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth++) {
    const label = auditFailureName(current);
    if (label !== 'Error') name = label;
    const codes = label === 'PostgresError' ? POSTGRES_CODES : CONNECTION_CODES;
    const code: unknown = Object.getOwnPropertyDescriptor(current, 'code')?.value;
    if (typeof code === 'string' && codes.has(code)) return { name, code };
    current = Object.getOwnPropertyDescriptor(current, 'cause')?.value;
  }
  return { name };
}

function safeAuditFailure(thrown: unknown): Error {
  const safe = new Error('Case-grant document audit failed');
  delete safe.stack;
  safe.name = 'Error';
  try {
    return Object.assign(safe, auditFailureLabels(thrown));
  } catch {
    // A thrown value can refuse inspection, for example through a revoked proxy.
    return safe;
  }
}

/** The document table the authorized read selected: the append looks only there. */
export type CaseGrantDocumentSource = 'claim_documents' | 'documents';

export type CaseGrantDocumentAuditEvent = Readonly<{
  homeTenantId: string;
  documentId: string;
  source: CaseGrantDocumentSource;
  action: string;
  entityType: string;
  metadata?: Record<string, unknown>;
}>;

// Document ids are unique per table, not across tables: the case is read only from the table the
// authorized read selected, so a same-id row in the other table can neither drop nor redirect it.
async function caseOfHomeDocument(
  source: CaseGrantDocumentSource,
  homeTenantId: string,
  documentId: string
): Promise<string | null> {
  if (source === 'claim_documents') {
    // db-access-guard: system-exempt -- reason: the case of one home-tenant document, to confirm the reader's grant before an audit append
    const [legacy] = await dbAdmin
      .select({ caseId: claimDocuments.claimId })
      .from(claimDocuments)
      .where(and(eq(claimDocuments.id, documentId), eq(claimDocuments.tenantId, homeTenantId)))
      .limit(1);
    return legacy?.caseId ?? null;
  }
  if (source !== 'documents') return null;
  // db-access-guard: system-exempt -- reason: the case of one home-tenant document, to confirm the reader's grant before an audit append
  const [polymorphic] = await dbAdmin
    .select({ caseId: documents.entityId })
    .from(documents)
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.tenantId, homeTenantId),
        eq(documents.entityType, 'claim')
      )
    )
    .limit(1);
  return polymorphic?.caseId ?? null;
}

/**
 * Appends the home-tenant audit row of one case-grant document read by the holder of `reader`.
 * Returns false (writing nothing) unless the document is a case document of `homeTenantId`, another
 * tenant than the reader's, and the reader's principal holds an active grant for that case.
 */
export async function appendCaseGrantDocumentAudit(
  reader: TenantAuthority,
  event: CaseGrantDocumentAuditEvent
): Promise<boolean> {
  try {
    const descriptor = readTenantAuthority(reader);
    const actorId = descriptor.principal?.userId;
    const homeTenantId = typeof event.homeTenantId === 'string' ? event.homeTenantId.trim() : '';
    const documentId = typeof event.documentId === 'string' ? event.documentId.trim() : '';
    if (!actorId || !homeTenantId || !documentId || homeTenantId === descriptor.tenantId)
      return false;
    if (
      !CASE_GRANT_DOCUMENT_ACTIONS.has(event.action) ||
      !CASE_GRANT_DOCUMENT_ENTITY_TYPES.has(event.entityType)
    ) {
      return false;
    }
    const metadata = {
      ...event.metadata,
      accessTenantId: descriptor.tenantId,
      viaCaseScopedGrant: true,
    };
    if (Buffer.byteLength(JSON.stringify(metadata), 'utf8') > MAX_METADATA_BYTES) return false;

    const caseId = await caseOfHomeDocument(event.source, homeTenantId, documentId);
    if (!caseId) return false;
    // db-access-guard: system-exempt -- reason: confirms the reader's own active grant for this home case before an audit append
    const [grant] = await dbAdmin
      .select({ id: caseScopedAccessGrants.id })
      .from(caseScopedAccessGrants)
      .where(
        and(
          eq(caseScopedAccessGrants.tenantId, homeTenantId),
          eq(caseScopedAccessGrants.accessTenantId, descriptor.tenantId),
          ne(caseScopedAccessGrants.tenantId, descriptor.tenantId),
          eq(caseScopedAccessGrants.caseId, caseId),
          eq(caseScopedAccessGrants.actorId, actorId),
          isNull(caseScopedAccessGrants.revokedAt),
          or(
            isNull(caseScopedAccessGrants.expiresAt),
            gt(caseScopedAccessGrants.expiresAt, new Date())
          )
        )
      )
      .limit(1);
    if (!grant) return false;

    // db-access-guard: system-exempt -- reason: fixed home-tenant audit row of a grant-confirmed case document read; no read returned
    await dbAdmin.insert(auditLog).values({
      id: randomUUID(),
      tenantId: homeTenantId,
      actorId,
      actorRole: descriptor.principal?.role ?? null,
      action: event.action,
      entityType: event.entityType,
      entityId: documentId,
      metadata,
    });
    return true;
  } catch (error) {
    throw safeAuditFailure(error);
  }
}
