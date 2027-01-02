import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

const termsVersion = 'test-sale-terms-v1';
const rate = '61.5';

export type FixtureSaleOffer = {
  plan_version_id: string;
  plan_id: string;
  tier: string;
  price_minor: string;
  members_included: number;
  entity_id: string;
  governing_law: string;
  terms_version: string;
  book_id: string;
  rate_id: string;
  amount_mkd_minor: string;
};

/** The cash an agent takes for the offer, stated here on its own and not read from the product. */
export function collectedCash({
  governing_law: law,
  price_minor: euro,
  amount_mkd_minor: denar,
}: Pick<FixtureSaleOffer, 'governing_law' | 'price_minor' | 'amount_mkd_minor'>) {
  if (law === 'XK') return { amount: Number(euro), currency: 'EUR' } as const;
  if (law === 'MK') return { amount: Number(denar), currency: 'MKD' } as const;
  throw new Error(`A test sale under the law ${law} has no cash rule`);
}

/** The database guards of the rate and sale tables read the tenant from these settings. */
export async function bindFixtureTenant(tx: postgres.TransactionSql, tenantId: string) {
  await tx`select set_config('app.current_tenant_id', ${tenantId}, true),
    set_config('app.current_access_tenant_id', ${tenantId}, true)`;
}

/** An account outside every seed cleanup: published versions and checked rates keep naming it. */
async function saleOffice(tx: postgres.TransactionSql, tenantId: string) {
  const id = `sale_office_${tenantId}`;
  await tx`insert into public."user"
    (id, tenant_id, name, email, "emailVerified", role, "createdAt", "updatedAt")
    values (${id}, ${tenantId}, 'Test sale office', ${id + '@example.test'}, true, 'user', now(), now())
    on conflict (id) do nothing`;
  return id;
}

async function legalEntity(tx: postgres.TransactionSql, tenantId: string) {
  // Inserting an entity also provisions the tenant's EUR to MKD rate book.
  await tx`insert into public.legal_entities as entity
    (id, tenant_id, legal_name, country_code, governing_law, terms_version)
    select id, id, legal_name, country_code, country_code, ${termsVersion}
    from public.tenants where id = ${tenantId}
    on conflict (id) do update set
      governing_law = coalesce(entity.governing_law, excluded.governing_law),
      terms_version = coalesce(entity.terms_version, excluded.terms_version)`;
}

/** Stores and checks today's rate, unless today's rate is already checked. */
async function checkedRate(tx: postgres.TransactionSql, tenantId: string, actorId: string) {
  const [book] = await tx<{ id: string }[]>`select id from public.exchange_rate_books
    where tenant_id = ${tenantId} and base = 'EUR' and quote = 'MKD' for update`;
  const [current] = await tx`select from public.membership_sale_rate_at(${tenantId}, ${book.id})
    where ready`;
  if (current) return book.id;

  const [{ day }] = await tx<{ day: string }[]>`
    select (clock_timestamp() at time zone 'Europe/Skopje')::date::text as day`;
  await tx`insert into public.exchange_rate_verification_limits (tenant_id, max_age_seconds)
    values (${tenantId}, 86400) on conflict do nothing`;
  await tx`insert into public.exchange_rate_check_windows
    (id, tenant_id, book_id, effective_on, opens_at, deadline_at, approval_ref)
    select ${randomUUID()}, ${tenantId}, ${book.id}, ${day}::date,
      ${day}::date::timestamp at time zone 'Europe/Skopje',
      (${day}::date + 1)::timestamp at time zone 'Europe/Skopje', 'test/sale-offer'
    where not exists (select from public.exchange_rate_check_windows
      where tenant_id = ${tenantId} and book_id = ${book.id} and effective_on = ${day}::date)`;
  await tx`insert into public.exchange_rates
    (id, tenant_id, book_id, base, quote, rate, effective_on, revision, source, caller_kind)
    select ${randomUUID()}, ${tenantId}, ${book.id}, 'EUR', 'MKD', ${rate}, ${day}::date, 1,
      'nbrm', 'inngest'
    where not exists (select from public.exchange_rates
      where tenant_id = ${tenantId} and book_id = ${book.id} and effective_on = ${day}::date)`;
  const checkId = randomUUID();
  await tx`insert into public.exchange_rate_check_events
    (id, tenant_id, book_id, legal_entity_id, actor_id, kind, operation_key)
    values (${checkId}, ${tenantId}, ${book.id}, ${tenantId}, ${actorId}, 'start', ${randomUUID()})`;
  await tx`insert into public.exchange_rate_verifications
    (id, tenant_id, legal_entity_id, book_id, rate_id, base, quote, rate_effective_on,
      observed_rate, source_ref, verified_by, operation_key, check_id)
    select ${randomUUID()}, r.tenant_id, ${tenantId}, r.book_id, r.id, r.base, r.quote,
      r.effective_on, r.rate, 'nbrm:test-sale-offer', ${actorId}, ${randomUUID()}, ${checkId}
    from public.exchange_rates r
    join public.exchange_rate_head_at(${tenantId}, ${book.id}, clock_timestamp()) head on head.id = r.id`;
  return book.id;
}

/** Some test tenants have no priced individual plan, and only a priced one can be sold. */
async function sellablePlan(tx: postgres.TransactionSql, tenantId: string, planId?: string) {
  const find = () => tx<{ id: string }[]>`select id from public.membership_plans
    where tenant_id = ${tenantId} and (${planId ?? null}::text is null or id = ${planId ?? null})
      and is_active and price > 0 and currency = 'EUR' and interval = 'year'
      and members_included = 1 and tier in ('basic', 'standard')
    order by id limit 1`;
  const [plan] = await find();
  if (plan) return plan;
  if (planId) throw new Error(`Plan ${planId} of ${tenantId} cannot be sold`);
  await tx`insert into public.membership_plans (id, tenant_id, name, tier, price, updated_at)
    values (${'sale_plan_' + tenantId}, ${tenantId}, 'Test sale plan', 'basic', 10, now())`;
  const [added] = await find();
  return added;
}

/**
 * Makes one plan of a test tenant sellable: legal terms, a published plan version and today's
 * checked rate, all through the guards of the database. A repeated call reuses what is in force.
 */
export function publishFixtureSaleOffer(
  client: postgres.Sql,
  tenantId: string,
  planId?: string
): Promise<FixtureSaleOffer> {
  return client.begin('isolation level read committed', async tx => {
    await tx`select pg_advisory_xact_lock(hashtext(${'test_sale_offer:' + tenantId}))`;
    await bindFixtureTenant(tx, tenantId);
    const actorId = await saleOffice(tx, tenantId);
    await legalEntity(tx, tenantId);
    const bookId = await checkedRate(tx, tenantId, actorId);
    const plan = await sellablePlan(tx, tenantId, planId);
    await tx`insert into public.membership_plan_versions
      (id, tenant_id, plan_id, version, legal_entity_id, tier, interval, members_included,
        list_price_minor, price_currency, published_by)
      select ${randomUUID()}, p.tenant_id, p.id,
        (select coalesce(max(version), 0) + 1 from public.membership_plan_versions
          where tenant_id = p.tenant_id and plan_id = p.id),
        ${tenantId}, p.tier::text, p.interval, p.members_included, (p.price * 100)::bigint,
        p.currency, ${actorId}
      from public.membership_plans p where p.tenant_id = ${tenantId} and p.id = ${plan.id}
        and not exists (select from public.membership_plan_versions
          where tenant_id = p.tenant_id and plan_id = p.id and withdrawn_at is null)`;
    const [offer] = await tx<FixtureSaleOffer[]>`
      select v.id as plan_version_id, v.plan_id, v.tier, v.list_price_minor::text as price_minor,
        v.members_included, e.id as entity_id, e.governing_law, e.terms_version,
        r.book_id, r.id as rate_id,
        (round(v.list_price_minor::numeric * r.rate * 0.01) * 100)::bigint::text as amount_mkd_minor
      from public.membership_plan_versions v
      join public.legal_entities e on (e.tenant_id, e.id) = (v.tenant_id, v.legal_entity_id)
      cross join public.membership_sale_rate_at(${tenantId}, ${bookId}) ready
      join public.exchange_rates r on (r.tenant_id, r.id) = (v.tenant_id, ready.rate_id)
      where v.tenant_id = ${tenantId} and v.plan_id = ${plan.id} and v.withdrawn_at is null
        and ready.ready
      order by v.version desc limit 1`;
    if (!offer) throw new Error(`The sale offer of ${tenantId} is not in force`);
    return offer;
  });
}
