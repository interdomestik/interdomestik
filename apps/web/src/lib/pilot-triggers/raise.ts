import { forEachInOrder } from '@/lib/in-order';
import { auditLog } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { and, eq, inArray } from 'drizzle-orm';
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
 * crash in between, or a second run at the same moment, repeats the alert and never loses it.
 * Without a confirmation nothing is written and the run fails. With `everyRun` the alert repeats as long as the finding exists. It carries no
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
      return [id, { ...finding, id, metadata: { ...metadata } }];
    })
  );
  const total = rows.size;
  await forEachInOrder(inParts([...rows.keys()]), async ids => {
    const known = await withTenantAuthority(authority, tx =>
      tx
        .select({ id: auditLog.id })
        .from(auditLog)
        .where(and(eq(auditLog.tenantId, tenantId), inArray(auditLog.id, ids)))
    );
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
    added += await withTenantAuthority(authority, async tx => {
      let written = 0;
      await forEachInOrder(part, async row => {
        // The fixed id decides which of two runs at once added the row: only that run gets it back.
        const own = await tx
          .insert(auditLog)
          .values({
            id: row.id,
            tenantId,
            actorId: row.actorId,
            actorRole: row.actorRole,
            action,
            entityType: row.entityType,
            entityId: row.entityId,
            metadata: row.metadata,
          })
          .onConflictDoNothing({ target: auditLog.id })
          .returning({ id: auditLog.id });
        written += own.length;
      });
      return written;
    });
  });
  return added;
}
