import { listScheduledTenantWork, type ScheduledTenantWork } from '@interdomestik/database';
import type { IngressCapability } from '@interdomestik/database/ingress';
import {
  findCrossTenantAttempts,
  readRefusedAccess,
  readVisibleSubjects,
  type AccessWindow,
  type RefusalLimits,
  type RefusedAccess,
} from '@interdomestik/domain-claims/case-access';

import { raisePilotTrigger, type TriggerFinding } from './raise';
import { failedTenants, runForEachTenant } from './run';

const HOUR_MS = 3_600_000;
/** An hourly run looks back over a day, so missed runs lose nothing. */
const ALERT_LOOKBACK_MS = 26 * HOUR_MS;

export type CaseAccessAlertResult = {
  /** False when a tenant could not be read or had too many refusals: a crossing could be missed. */
  ok: boolean;
  tenants: { tenantId: string; refused: number; crossTenant: number; raised: number }[];
  failed: string[];
  /** Tenants with more refusals in the window than one run reads. */
  overLimit: string[];
};

function toFinding(attempt: RefusedAccess): TriggerFinding {
  const { actorId, subject, subjectId, day } = attempt;
  return {
    // One finding for one person, target and day, however often it was tried.
    key: [actorId ?? 'nobody', subject, subjectId, day],
    actorId: attempt.actorId,
    actorRole: attempt.actorRole,
    entityType: attempt.subject,
    entityId: attempt.subjectId,
    metadata: { refusalId: attempt.refusalId },
  };
}

const idsOf = (refused: readonly RefusedAccess[], subject: RefusedAccess['subject']) => [
  ...new Set(refused.filter(item => item.subject === subject).map(item => item.subjectId)),
];

/** Finds and raises the refused attempts of the window that reached into another tenant. */
export async function alertCrossTenantAccess(
  tenants: readonly ScheduledTenantWork[],
  window: AccessWindow,
  limits?: RefusalLimits
): Promise<CaseAccessAlertResult> {
  const read = await runForEachTenant('refusals', tenants, work =>
    readRefusedAccess(work.authority, window, limits)
  );
  const refused = read.flatMap(run => (run.ok ? run.value.refused : []));
  const asked = { claim: idsOf(refused, 'claim'), document: idsOf(refused, 'document') };
  const seen = await runForEachTenant('visibility', tenants, work =>
    readVisibleSubjects(work.authority, asked)
  );
  // Without the own tenant's answer an own case would look foreign, so such a tenant is left out.
  const access = seen.flatMap(run => {
    const own = read.find(other => other.tenantId === run.tenantId);
    const refusals = own?.ok ? own.value.refused : [];
    return run.ok ? [{ tenantId: run.tenantId, refused: refusals, visible: run.value }] : [];
  });
  const attempts = new Map(
    findCrossTenantAttempts(access).map(row => [row.tenantId, row.attempts])
  );
  const overLimit = read.flatMap(run => (run.ok && run.value.overLimit ? [run.tenantId] : []));
  const raised = await runForEachTenant('alert', tenants, async ({ tenantId, authority }) => {
    // Noise never hides itself: too many refusals are an alert of their own.
    if (overLimit.includes(tenantId)) {
      const day = window.to.toISOString().slice(0, 10);
      const finding = { key: [day], entityType: 'tenant', entityId: tenantId, metadata: { day } };
      await raisePilotTrigger(authority, 'case_refusals_over_limit', [finding], { everyRun: true });
    }
    const crossings = attempts.get(tenantId) ?? [];
    return raisePilotTrigger(authority, 'case_access_across_tenants', crossings.map(toFinding), {
      everyRun: false,
    });
  });
  const failed = [...new Set(failedTenants([...read, ...seen, ...raised]))];
  return {
    ok: failed.length === 0 && overLimit.length === 0,
    tenants: access.map(({ tenantId, refused: own }) => {
      const run = raised.find(item => item.tenantId === tenantId);
      return {
        tenantId,
        refused: own.length,
        crossTenant: attempts.get(tenantId)?.length ?? 0,
        raised: run?.ok ? run.value : 0,
      };
    }),
    failed,
    overLimit,
  };
}

/** Hourly: suspension trigger (a) of DIRECTION 6.4. */
export async function runCaseAccessAlert(
  ingress: IngressCapability<'cron' | 'inngest'>,
  now = new Date()
): Promise<CaseAccessAlertResult> {
  // A little ahead of the clock, so a row stamped by another server is not left out.
  const to = new Date(now.getTime() + HOUR_MS);
  const from = new Date(now.getTime() - ALERT_LOOKBACK_MS);
  return alertCrossTenantAccess(await listScheduledTenantWork(ingress), { from, to });
}
