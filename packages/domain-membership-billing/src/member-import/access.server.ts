import type { TenantTransaction } from '@interdomestik/database';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { sql } from 'drizzle-orm';
import { skopjeDate } from '../port/calendar';
import { liveSession, requireFact, type Scope, type Target } from './protocol.server';

export async function principal(tx: TenantTransaction, s: Scope) {
  requireFact(
    readTenantAuthority(s.authority).purpose === 'session' &&
      (await liveSession(s.authority, s.provider, s.tenant)),
    'forbidden'
  );
  const [row] = await tx.execute<{ instant: string; ms: string }>(sql`
    select statement_timestamp()::text as instant, extract(epoch from statement_timestamp())*1000 as ms
    from public."user" u
    join public.legal_entities e on e.tenant_id=u.tenant_id
    where u.tenant_id=${s.tenant} and e.id=${s.entity} and e.is_active
      and u.id=${s.actor} and u.role=${s.role} and not u.tenant_classification_pending
      and current_setting('transaction_isolation')='read committed'
      and current_setting('app.current_actor_id',true)=u.id
      and current_setting('app.current_actor_role',true)=u.role
      and current_setting('app.current_access_tenant_id',true)=u.tenant_id
      and current_setting('app.current_tenant_id',true)=u.tenant_id`);
  requireFact(row, 'forbidden');
  return { instant: row.instant, at: new Date(Number(row.ms)) };
}

export async function assignment(tx: TenantTransaction, s: Scope, t: Target) {
  const rows = await tx.execute<{ id: string }>(sql`
    select id from public.membership_import_assignments
    where tenant_id=${s.tenant} and legal_entity_id=${s.entity} and staff_user_id=${s.actor}
      and capacity=${s.role === 'staff' ? 'import' : 'decision'}
      and source_key is not distinct from ${t.source}::text and sponsor_id is not distinct from ${t.sponsor}::text
      and revoked_at is null and valid_from<=statement_timestamp() and statement_timestamp()<valid_until
    limit 2`);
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
  const [year] = await tx.execute<{ capacity: number }>(sql`
    select current_limit as capacity from public.sponsor_contract_years
    where tenant_id=${s.tenant} and legal_entity_id=${s.entity} and id=${t.year}
      and sponsor_id=${t.sponsor} and term_id=${t.term} and agreement_key=${agreement}
      and starts_on<=${day}::date and ends_before>${day}::date and current_limit<=signed_ceiling`);
  requireFact(year);
  return year.capacity;
}

export async function lockOperation(
  tx: TenantTransaction,
  s: Scope,
  namespace: string,
  key: string
) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify(['wp18', s.tenant, namespace, key])},0))`
  );
}
