import {
  and,
  auditLog,
  claimDocuments,
  claims,
  documents,
  eq,
  inArray,
} from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { asc, gte, lt, sql } from 'drizzle-orm';

/** One run reads at most this many refusals of one tenant; more is an error, never a cut list. */
export const REFUSAL_LIMIT = 2_000;

export type CaseSubject = 'claim' | 'document';
export type AccessWindow = Readonly<{ from: Date; to: Date }>;
export type RefusedAccess = Readonly<{
  refusalId: string;
  actorId: string | null;
  actorRole: string | null;
  subject: CaseSubject;
  subjectId: string;
  /** The refusing code itself knew that the target belongs to another tenant. */
  declaredForeign: boolean;
}>;
export type VisibleSubjects = Readonly<Record<CaseSubject, ReadonlySet<string>>>;

export const REFUSED_DOCUMENT_ACTIONS = ['document.forbidden', 'document.not_found'];

/** The refused attempts on a case or a document in the window, as this tenant recorded them. */
export async function readRefusedAccess(
  authority: TenantAuthority,
  { from, to }: AccessWindow
): Promise<RefusedAccess[]> {
  const { tenantId } = readTenantAuthority(authority);
  const rows = await withTenantAuthority(authority, tx =>
    tx
      .select({
        id: auditLog.id,
        action: auditLog.action,
        entityId: auditLog.entityId,
        actorId: auditLog.actorId,
        actorRole: auditLog.actorRole,
        subjectType: sql<string | null>`${auditLog.metadata} #>> '{subject,type}'`,
        subjectId: sql<string | null>`${auditLog.metadata} #>> '{subject,id}'`,
        reason: sql<string | null>`${auditLog.metadata} ->> 'reason'`,
      })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenantId, tenantId),
          inArray(auditLog.action, ['action.refused', ...REFUSED_DOCUMENT_ACTIONS]),
          gte(auditLog.createdAt, from),
          lt(auditLog.createdAt, to)
        )
      )
      .orderBy(asc(auditLog.createdAt), asc(auditLog.id))
      .limit(REFUSAL_LIMIT + 1)
  );
  if (rows.length > REFUSAL_LIMIT) throw new Error('case_access_refusals_over_limit');
  return rows.flatMap(row => {
    const byAction = row.action === 'action.refused';
    const subject = byAction ? row.subjectType : 'document';
    const declaredForeign = row.reason === 'cross_tenant';
    if (subject !== 'claim' && subject !== 'document' && !declaredForeign) return [];
    const subjectId = byAction ? row.subjectId : row.entityId;
    return [
      {
        refusalId: row.id,
        actorId: row.actorId,
        actorRole: row.actorRole,
        subject: subject === 'document' ? 'document' : 'claim',
        subjectId: subjectId ?? 'unknown',
        declaredForeign,
      },
    ];
  });
}

/** Which of these ids are cases or documents that this tenant can see. */
export async function readVisibleSubjects(
  authority: TenantAuthority,
  asked: Readonly<Record<CaseSubject, readonly string[]>>
): Promise<VisibleSubjects> {
  const caseIds = [...asked.claim];
  const documentIds = [...asked.document];
  return withTenantAuthority(authority, async tx => {
    // The row policy of the authority's tenant decides what is visible, a granted case included.
    // db-access-guard: tenant-scoped -- reason: existence of ids under the row policy of one tenant; ids only
    const seenCases = caseIds.length
      ? await tx.select({ id: claims.id }).from(claims).where(inArray(claims.id, caseIds))
      : [];
    if (documentIds.length === 0) {
      return { claim: new Set(seenCases.map(row => row.id)), document: new Set<string>() };
    }
    // db-access-guard: tenant-scoped -- reason: existence of ids under the row policy of one tenant; ids only
    const evidence = await tx
      .select({ id: claimDocuments.id })
      .from(claimDocuments)
      .where(inArray(claimDocuments.id, documentIds));
    // db-access-guard: tenant-scoped -- reason: existence of ids under the row policy of one tenant; ids only
    const other = await tx
      .select({ id: documents.id })
      .from(documents)
      .where(inArray(documents.id, documentIds));
    return {
      claim: new Set(seenCases.map(row => row.id)),
      document: new Set([...evidence, ...other].map(row => row.id)),
    };
  });
}

export type TenantAccess = Readonly<{
  tenantId: string;
  refused: readonly RefusedAccess[];
  visible: VisibleSubjects;
}>;

/**
 * The refused attempts that reached for another tenant's case or document: not visible in the
 * person's own tenant and visible in another one. An id that exists nowhere is a mistyped address,
 * and one of the own tenant is a question of role or branch: neither is a crossing.
 */
export function findCrossTenantAttempts(tenants: readonly TenantAccess[]) {
  return tenants.map(({ tenantId, refused, visible }) => ({
    tenantId,
    attempts: refused.filter(
      ({ declaredForeign, subject, subjectId }) =>
        declaredForeign ||
        (!visible[subject].has(subjectId) &&
          tenants.some(
            other => other.tenantId !== tenantId && other.visible[subject].has(subjectId)
          ))
    ),
  }));
}
