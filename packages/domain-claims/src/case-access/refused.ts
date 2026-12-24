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
import { desc, gte, lt, or, sql } from 'drizzle-orm';

import { forEachInOrder } from '../in-order';

/** Refusals are read page by page. Beyond the ceiling the newest ones are judged and it is said. */
export type RefusalLimits = Readonly<{ page: number; ceiling: number }>;
const LIMITS: RefusalLimits = { page: 1_000, ceiling: 20_000 };
const IDS_PER_QUERY = 1_000;

export type CaseSubject = 'claim' | 'document';
export type AccessWindow = Readonly<{ from: Date; to: Date }>;
export type RefusedAccess = Readonly<{
  refusalId: string;
  /** The UTC day of the refusal, YYYY-MM-DD. */
  day: string;
  actorId: string | null;
  actorRole: string | null;
  subject: CaseSubject;
  subjectId: string;
  /** The refusing code itself knew that the target belongs to another tenant. */
  declaredForeign: boolean;
}>;
export type VisibleSubjects = Readonly<Record<CaseSubject, ReadonlySet<string>>>;

export const REFUSED_DOCUMENT_ACTIONS = ['document.forbidden', 'document.not_found'];

type Cursor = Readonly<{ at: string; id: string }>;

/** One page, newest first. The time is compared as text of full precision, never as a JS date. */
function readRefusalPage(
  authority: TenantAuthority,
  { from, to }: AccessWindow,
  limit: number,
  after: Cursor | null
) {
  const { tenantId } = readTenantAuthority(authority);
  return withTenantAuthority(authority, tx =>
    tx
      .select({
        id: auditLog.id,
        at: sql<string>`to_char(${auditLog.createdAt}, 'YYYY-MM-DD HH24:MI:SS.US')`,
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
          lt(auditLog.createdAt, to),
          after
            ? or(
                lt(auditLog.createdAt, sql`${after.at}::timestamp`),
                and(eq(auditLog.createdAt, sql`${after.at}::timestamp`), lt(auditLog.id, after.id))
              )
            : undefined
        )
      )
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(limit)
  );
}

type RefusalRow = Awaited<ReturnType<typeof readRefusalPage>>[number];

async function readRefusalRows(
  authority: TenantAuthority,
  window: AccessWindow,
  { page, ceiling }: RefusalLimits,
  read: readonly RefusalRow[] = []
): Promise<readonly RefusalRow[]> {
  // One row above the ceiling is enough to know that there are more.
  const limit = Math.min(page, ceiling + 1 - read.length);
  const rows = await readRefusalPage(authority, window, limit, read.at(-1) ?? null);
  const all = [...read, ...rows];
  if (rows.length < limit || all.length > ceiling) return all;
  return readRefusalRows(authority, window, { page, ceiling }, all);
}

function toRefusedAccess(row: RefusalRow): RefusedAccess[] {
  const byAction = row.action === 'action.refused';
  const subject = byAction ? row.subjectType : 'document';
  const declaredForeign = row.reason === 'cross_tenant';
  if (subject !== 'claim' && subject !== 'document' && !declaredForeign) return [];
  const subjectId = byAction ? row.subjectId : row.entityId;
  return [
    {
      refusalId: row.id,
      day: row.at.slice(0, 10),
      actorId: row.actorId,
      actorRole: row.actorRole,
      subject: subject === 'document' ? 'document' : 'claim',
      subjectId: subjectId ?? 'unknown',
      declaredForeign,
    },
  ];
}

/**
 * The refused attempts on a case or a document in the window, as this tenant recorded them, newest
 * first. `overLimit` says that older ones were not read: noise must never switch the alert off, so
 * the caller judges what was read and raises an alert of its own for the rest.
 */
export async function readRefusedAccess(
  authority: TenantAuthority,
  window: AccessWindow,
  limits: RefusalLimits = LIMITS
): Promise<{ refused: RefusedAccess[]; overLimit: boolean }> {
  const rows = await readRefusalRows(authority, window, limits);
  return {
    refused: rows.slice(0, limits.ceiling).flatMap(toRefusedAccess),
    overLimit: rows.length > limits.ceiling,
  };
}

function inParts(ids: readonly string[]): string[][] {
  const parts = Math.ceil(ids.length / IDS_PER_QUERY);
  return Array.from({ length: parts }, (_, i) =>
    ids.slice(i * IDS_PER_QUERY, (i + 1) * IDS_PER_QUERY)
  );
}

/** Which of these ids are cases or documents that this tenant can see. */
export async function readVisibleSubjects(
  authority: TenantAuthority,
  asked: Readonly<Record<CaseSubject, readonly string[]>>
): Promise<VisibleSubjects> {
  const visible = { claim: new Set<string>(), document: new Set<string>() };
  await withTenantAuthority(authority, async tx => {
    // The row policy of the authority's tenant decides what is visible, a granted case included.
    await forEachInOrder(inParts(asked.claim), async ids => {
      // db-access-guard: tenant-scoped -- reason: existence of ids under the row policy of one tenant; ids only
      const rows = await tx.select({ id: claims.id }).from(claims).where(inArray(claims.id, ids));
      for (const { id } of rows) visible.claim.add(id);
    });
    await forEachInOrder(inParts(asked.document), async ids => {
      // db-access-guard: tenant-scoped -- reason: existence of ids under the row policy of one tenant; ids only
      const evidence = await tx
        .select({ id: claimDocuments.id })
        .from(claimDocuments)
        .where(inArray(claimDocuments.id, ids));
      // db-access-guard: tenant-scoped -- reason: existence of ids under the row policy of one tenant; ids only
      const other = await tx
        .select({ id: documents.id })
        .from(documents)
        .where(inArray(documents.id, ids));
      for (const { id } of [...evidence, ...other]) visible.document.add(id);
    });
  });
  return visible;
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
