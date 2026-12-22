import type { TenantTransaction } from '@interdomestik/database';
import {
  legalEntities,
  membershipImportAssignments as assignments,
  sponsorContractYears as years,
  user,
} from '@interdomestik/database/schema';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import { skopjeDate } from '../port/calendar';
import { liveSession, requireFact, type Scope, type Target } from './protocol.server';

export async function principal(tx: TenantTransaction, s: Scope) {
  requireFact(
    readTenantAuthority(s.authority).purpose === 'session' &&
      (await liveSession(s.authority, s.provider, s.tenant)),
    'forbidden'
  );
  const [row] = await tx
    .select({
      instant: sql<string>`statement_timestamp()::text`,
      ms: sql<string>`extract(epoch from statement_timestamp())*1000`,
    })
    .from(user)
    .innerJoin(legalEntities, eq(legalEntities.tenantId, user.tenantId))
    .where(
      withTenant(
        s.tenant,
        user.tenantId,
        and(
          eq(legalEntities.id, s.entity),
          eq(legalEntities.isActive, true),
          eq(user.id, s.actor),
          eq(user.role, s.role),
          eq(user.tenantClassificationPending, false),
          sql`current_setting('transaction_isolation')='read committed'`,
          sql`current_setting('app.current_actor_id',true)=${user.id}`,
          sql`current_setting('app.current_actor_role',true)=${user.role}`,
          sql`current_setting('app.current_access_tenant_id',true)=${user.tenantId}`,
          sql`current_setting('app.current_tenant_id',true)=${user.tenantId}`
        )
      )
    );
  requireFact(row, 'forbidden');
  return { instant: row.instant, at: new Date(Number(row.ms)) };
}

export async function assignment(
  tx: TenantTransaction,
  s: Scope,
  t: Pick<Target, 'source' | 'sponsor'>
) {
  const rows = await tx
    .select({ id: assignments.id })
    .from(assignments)
    .where(
      withTenant(
        s.tenant,
        assignments.tenantId,
        and(
          eq(assignments.legalEntityId, s.entity),
          eq(assignments.staffUserId, s.actor),
          eq(assignments.capacity, s.role === 'staff' ? 'import' : 'decision'),
          sql`${assignments.sourceKey} is not distinct from ${t.source}::text`,
          sql`${assignments.sponsorId} is not distinct from ${t.sponsor}::text`,
          isNull(assignments.revokedAt),
          lte(assignments.validFrom, sql`statement_timestamp()`),
          gt(assignments.validUntil, sql`statement_timestamp()`)
        )
      )
    )
    .limit(2);
  requireFact(rows.length === 1, 'forbidden');
  return rows[0].id;
}

export async function liveYear(
  tx: TenantTransaction,
  s: Scope,
  t: Target,
  agreement: string,
  at: Date
) {
  const day = skopjeDate(at);
  const [year] = await tx
    .select({ capacity: years.currentLimit })
    .from(years)
    .where(
      withTenant(
        s.tenant,
        years.tenantId,
        and(
          eq(years.legalEntityId, s.entity),
          sql`${years.id}=${t.year}`,
          sql`${years.sponsorId}=${t.sponsor}`,
          sql`${years.termId}=${t.term}`,
          eq(years.agreementKey, agreement),
          lte(years.startsOn, sql`${day}::date`),
          gt(years.endsBefore, sql`${day}::date`),
          lte(years.currentLimit, years.signedCeiling)
        )
      )
    );
  requireFact(year);
  return year.capacity;
}

export async function lockOperation(
  tx: TenantTransaction,
  s: Scope,
  namespace: string,
  key: string
) {
  const lockKey = JSON.stringify(['wp18', s.tenant, namespace, key]);
  await tx
    .select({ locked: sql`pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))` })
    .from(sql`(values (1)) as operation_lock(once)`);
}
