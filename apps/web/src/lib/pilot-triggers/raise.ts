import { auditLog } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import * as Sentry from '@sentry/nextjs';
import { and, eq, inArray } from 'drizzle-orm';
import { createHash } from 'node:crypto';

/** The three suspension triggers of DIRECTION 6.4. */
export type PilotTrigger =
  'case_access_across_tenants' | 'sale_while_closed' | 'activation_without_payment';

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
  const known = await withTenantAuthority(authority, tx =>
    tx
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(and(eq(auditLog.tenantId, tenantId), inArray(auditLog.id, [...rows.keys()])))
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
  if (rows.size > 0) {
    await withTenantAuthority(authority, tx =>
      tx
        .insert(auditLog)
        .values([...rows.values()])
        .onConflictDoNothing({ target: auditLog.id })
    );
  }
  return rows.size;
}
