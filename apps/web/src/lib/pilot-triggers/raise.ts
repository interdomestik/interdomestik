import { forEachInOrder } from '@/lib/in-order';
import { auditLog } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';

import { deliverAlert } from './deliver';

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

/** A statement holds a limited number of values, so a long list goes in parts. */
function inParts<T>(items: readonly T[]): T[][] {
  return Array.from({ length: Math.ceil(items.length / ROWS_PER_QUERY) }, (_, i) =>
    items.slice(i * ROWS_PER_QUERY, (i + 1) * ROWS_PER_QUERY)
  );
}

/**
 * Raises one trigger for one tenant and returns the number of findings that this run added. At
 * least once is the promise: the alert is delivered and confirmed first and the rows follow, so a
 * crash in between repeats the alert and never loses it. Without a confirmation nothing is written
 * and the run fails. With `everyRun` the alert repeats as long as the finding exists. It carries no
 * person and no case.
 */
export async function raisePilotTrigger(
  authority: TenantAuthority,
  trigger: PilotTrigger,
  findings: readonly TriggerFinding[],
  { everyRun }: { everyRun: boolean }
): Promise<number> {
  if (findings.length === 0) return 0;
  const { tenantId } = readTenantAuthority(authority);
  const action = `pilot_trigger.${trigger}`;
  const rows = new Map(
    findings.map(({ key, metadata, ...finding }) => {
      const id = fixedAuditId([trigger, tenantId, ...key]);
      return [id, { ...finding, id, tenantId, action, metadata: { ...metadata } }];
    })
  );
  const total = rows.size;
  return withTenantAuthority(authority, async tx => {
    // Two runs at once take turns, so the second one meets the rows of the first.
    const lockKey = `pilot-trigger:${trigger}:${tenantId}`;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lockKey}))`);
    await forEachInOrder(inParts([...rows.keys()]), async ids => {
      const known = await tx
        .select({ id: auditLog.id })
        .from(auditLog)
        .where(and(eq(auditLog.tenantId, tenantId), inArray(auditLog.id, ids)));
      for (const { id } of known) rows.delete(id);
    });
    if (everyRun || rows.size > 0) {
      await deliverAlert(action, {
        level: 'error',
        tags: { pilot_trigger: trigger, tenantId },
        extra: { findings: total, newFindings: rows.size },
        fingerprint: ['pilot-trigger', trigger, tenantId],
      });
    }
    let added = 0;
    await forEachInOrder(inParts([...rows.values()]), async part => {
      const written = await tx
        .insert(auditLog)
        .values(part)
        .onConflictDoNothing({ target: auditLog.id })
        .returning({ id: auditLog.id });
      added += written.length;
    });
    return added;
  });
}
