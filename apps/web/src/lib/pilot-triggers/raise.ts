import { forEachInOrder } from '@/lib/in-order';
import { auditLog, type TenantTransaction } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import * as Sentry from '@sentry/nextjs';
import { and, eq, inArray } from 'drizzle-orm';
import { createHash } from 'node:crypto';

/** The three suspension triggers of DIRECTION 6.4, and the alert that (a) could not see it all. */
export type PilotTrigger =
  | 'case_access_across_tenants'
  | 'case_refusals_over_limit'
  | 'sale_while_closed'
  | 'activation_without_payment';

export type TriggerFinding = Readonly<{
  /** What makes this finding one and the same in every run. */
  key: readonly string[];
  actorId?: string | null;
  actorRole?: string | null;
  entityType: string;
  entityId: string;
  /** Ids and codes only. */
  metadata: Readonly<Record<string, string>>;
}>;

/** A fixed id, so a repeated run finds or meets the row it wrote before. */
export function fixedAuditId(parts: readonly string[]): string {
  return `pilot_${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`;
}

const ROWS_PER_QUERY = 1_000;

/** One tenant transaction for each part of a long list: a statement holds a limited number of values. */
async function inParts<T>(
  authority: TenantAuthority,
  items: readonly T[],
  query: (tx: TenantTransaction, part: T[]) => Promise<{ id: string }[]>
): Promise<{ id: string }[]> {
  const found: { id: string }[] = [];
  const starts = Array.from(
    { length: Math.ceil(items.length / ROWS_PER_QUERY) },
    (_, i) => i * ROWS_PER_QUERY
  );
  await forEachInOrder(starts, async start => {
    const part = items.slice(start, start + ROWS_PER_QUERY);
    found.push(...(await withTenantAuthority(authority, tx => query(tx, part))));
  });
  return found;
}

/**
 * Raises one trigger for one tenant and returns the number of findings that are new. The alert goes
 * out first and the rows follow, so a crash in between repeats the alert and never loses it. With
 * `everyRun` the alert repeats as long as the finding exists. It carries no person and no case.
 */
export async function raisePilotTrigger(
  authority: TenantAuthority,
  trigger: PilotTrigger,
  findings: readonly TriggerFinding[],
  { everyRun }: { everyRun: boolean }
): Promise<number> {
  if (findings.length === 0) return 0;
  const { tenantId } = readTenantAuthority(authority);
  const rows = new Map(
    findings.map(({ key, metadata, ...finding }) => {
      const id = fixedAuditId([trigger, tenantId, ...key]);
      const action = `pilot_trigger.${trigger}`;
      return [id, { ...finding, id, tenantId, action, metadata: { ...metadata } }];
    })
  );
  const ids = [...rows.keys()];
  const known = await inParts(authority, ids, (tx, part) =>
    tx
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(and(eq(auditLog.tenantId, tenantId), inArray(auditLog.id, part)))
  );
  const total = rows.size;
  for (const { id } of known) rows.delete(id);
  if (everyRun || rows.size > 0) {
    Sentry.captureMessage(`pilot_trigger.${trigger}`, {
      level: 'error',
      tags: { pilot_trigger: trigger, tenantId },
      extra: { findings: total, newFindings: rows.size },
      fingerprint: ['pilot-trigger', trigger, tenantId],
    });
  }
  await inParts(authority, [...rows.values()], (tx, part) =>
    tx
      .insert(auditLog)
      .values(part)
      .onConflictDoNothing({ target: auditLog.id })
      .returning({ id: auditLog.id })
  );
  return rows.size;
}
