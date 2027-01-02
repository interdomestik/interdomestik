import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Data } from './runtime-grants-matrix.catalog';
import type { FixtureContext } from './runtime-grants-matrix-fixture';
import type { Override } from './runtime-grants-matrix-overrides';

const PAIR = { base: 'EUR', quote: 'MKD' };
const STAMP = '2024-01-01T12:00:00Z';

async function skopjeDay(tx: FixtureContext['tx']) {
  const [day] = await tx<{ today: string; opens: string; deadline: string }[]>`
    select today::text, (today::timestamp at time zone 'Europe/Skopje')::text as opens,
      ((today + 1)::timestamp at time zone 'Europe/Skopje')::text as deadline
    from (select (statement_timestamp() at time zone 'Europe/Skopje')::date as today) as local_day`;
  return day;
}

async function activeWindow({ tx, scope, parent }: FixtureContext) {
  const day = await skopjeDay(tx);
  const book = await parent('exchange_rate_books', { tenant_id: scope.tenant, ...PAIR }, true);
  const window = await parent(
    'exchange_rate_check_windows',
    {
      book_id: book.id,
      effective_on: day.today,
      opens_at: day.opens,
      deadline_at: day.deadline,
      ...PAIR,
    },
    true
  );
  const rate = await parent('exchange_rates', { book_id: book.id, effective_on: day.today }, true);
  return { book, window, rate };
}

async function saleInput(context: FixtureContext) {
  const { tx, scope, parent } = context;
  const { rate, book, window } = await activeWindow(context);
  const { id: bookId } = book;
  const { id: rateId } = rate;
  assert.ok(typeof bookId === 'string', 'exchange rate book fixture must have a text ID');
  assert.ok(typeof rateId === 'string', 'exchange rate fixture must have a text ID');
  const [{ ready }] = await tx<{ ready: boolean }[]>`
    select ready from public.membership_sale_rate_at(${scope.tenant}, ${bookId})`;
  if (!ready) {
    await parent('exchange_rate_verifications', { rate_id: rateId });
  }
  const offer = await parent('membership_plan_versions');
  const { id: offerId } = offer;
  const leadId = context.values.lead_id;
  const lead =
    typeof leadId === 'string' ? await parent('member_leads', { id: leadId }, true) : undefined;
  const buyer = lead ?? (await parent('user', { role: 'member' }));
  const buyerKind = lead ? 'lead' : 'member';
  const { id: buyerId } = buyer;
  assert.ok(typeof offerId === 'string', 'membership plan version fixture must have a text ID');
  assert.ok(typeof buyerId === 'string', 'sale buyer fixture must have a text ID');
  const price = Number(offer.list_price_minor);
  const amount = Math.round((price * Number(rate.rate)) / 100) * 100;
  const channel = 'cash';
  const terms = 'matrix-terms';
  const [{ hash }] = await tx<{ hash: string }[]>`
    select public.membership_individual_sale_hash(
      ${buyerKind}, ${buyerId}, ${offerId}, ${terms}, ${rateId}, ${amount}, ${channel}
    ) as hash`;
  const claim = {
    tenant_id: scope.tenant,
    operation_key: randomUUID(),
    request_hash: hash,
    claimed_at: STAMP,
  };
  const sale: Data = {
    ...claim,
    id: randomUUID(),
    kind: 'individual',
    plan_version_id: offerId,
    plan_id: offer.plan_id,
    legal_entity_id: offer.legal_entity_id,
    price_currency: offer.price_currency,
    price_minor: price,
    governing_law: 'MK',
    terms_version: terms,
    rate_id: rateId,
    rate_book_id: bookId,
    rate: rate.rate,
    rate_base: rate.base,
    rate_quote: rate.quote,
    rate_effective_on: rate.effective_on,
    amount_mkd_minor: amount,
    channel,
    sold_by: lead?.agent_id ?? scope.actor.id,
    sold_at: STAMP,
    sold_on: window.effective_on,
    due_on: window.effective_on,
    buyer_kind: buyerKind,
    ...(lead
      ? { lead_id: buyerId, agent_id: lead.agent_id, branch_id: lead.branch_id }
      : { member_user_id: buyerId }),
    list_price_minor: price,
    plan_tier: offer.tier,
    plan_members_included: offer.members_included,
  };
  delete sale.claimed_at;
  return { claim, sale };
}

export const rateAndSaleOverrides: Record<string, Override> = {
  exchange_rate_books: ({ values }) => {
    Object.assign(values, PAIR);
  },
  async exchange_rate_check_windows({ tx, scope, values, parent }) {
    const day = await skopjeDay(tx);
    const book = await parent('exchange_rate_books', { tenant_id: scope.tenant, ...PAIR }, true);
    Object.assign(values, {
      book_id: book.id,
      ...PAIR,
      effective_on: values.effective_on ?? day.today,
      opens_at: values.opens_at ?? day.opens,
      deadline_at: values.deadline_at ?? day.deadline,
    });
  },
  async exchange_rates({ scope, values, parent }) {
    const book = await parent('exchange_rate_books', { tenant_id: scope.tenant, ...PAIR }, true);
    const date = values.effective_on ?? '2024-01-01';
    assert.ok(
      typeof date === 'string' || typeof date === 'number',
      'exchange rate fixture must have a scalar effective date'
    );
    const effectiveOn = typeof date === 'number' ? date.toString() : date;
    const monday = new Date(effectiveOn);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    Object.assign(values, {
      book_id: book.id,
      ...PAIR,
      effective_on: effectiveOn,
      week_starts_on: monday.toISOString().slice(0, 10),
      revision: 1,
      source: 'nbrm',
      caller_kind: 'inngest',
      rate: 61.5,
      stored_at: STAMP,
    });
    return {
      insertDenial: { code: '23503', constraint_name: 'exchange_rates_book_fk' },
      serverColumns: ['stored_at'],
    };
  },
  async exchange_rate_check_events(context) {
    const { values, scope, parent } = context;
    const { book, window } = await activeWindow(context);
    Object.assign(values, {
      kind: 'start',
      book_id: book.id,
      window_id: window.id,
      actor_id: scope.actor.id,
      legal_entity_id: (await parent('legal_entities')).id,
      occurred_at: STAMP,
    });
    return {
      insertDenial: { code: '42501', message: /^Rate check event requires bound tenant$/u },
      serverColumns: ['occurred_at'],
    };
  },
  async exchange_rate_verifications(context) {
    const { tx, scope, parent, values } = context;
    const { book, rate } = await activeWindow(context);
    const [pending] = await tx<{ id: string; legal_entity_id: string; actor_id: string }[]>`
      select id, legal_entity_id, actor_id from exchange_rate_check_events
      where tenant_id = ${scope.tenant} and kind = 'start'
        and not public.exchange_rate_check_completed(tenant_id, book_id, id)
      order by start_order desc limit 1`;
    const check = pending ?? (await parent('exchange_rate_check_events'));
    Object.assign(values, {
      book_id: book.id,
      rate_id: rate.id,
      ...PAIR,
      rate_effective_on: rate.effective_on,
      observed_rate: rate.rate,
      source_ref: 'matrix/rate-verification',
      check_id: check.id,
      legal_entity_id: check.legal_entity_id,
      verified_by: check.actor_id,
      verified_at: STAMP,
    });
    return {
      insertDenial: { code: '42501', message: /^Rate verification requires bound tenant$/u },
      serverColumns: ['verified_at'],
    };
  },
  exchange_rate_verification_limits: ({ values }) => {
    values.max_age_seconds = 86400;
  },
  legal_entities: ({ values }) => {
    Object.assign(values, { governing_law: 'MK', terms_version: 'matrix-terms', is_active: true });
  },
  membership_plans: ({ values }) => {
    Object.assign(values, {
      tier: 'basic',
      interval: 'year',
      currency: 'EUR',
      price: 10,
      is_active: true,
      members_included: 1,
    });
  },
  async membership_plan_versions({ scope, parent, values }) {
    const plan = await parent('membership_plans');
    const entity = await parent('legal_entities');
    Object.assign(values, {
      plan_id: plan.id,
      legal_entity_id: entity.id,
      version: 1,
      tier: plan.tier,
      interval: plan.interval,
      members_included: plan.members_included,
      list_price_minor: Number(plan.price) * 100,
      price_currency: plan.currency,
      published_by: scope.actor.id,
      published_at: STAMP,
    });
    return {
      insertDenial: { code: '23514', constraint_name: 'membership_plan_versions_copy_guard' },
      serverColumns: ['published_at'],
    };
  },
  async membership_sales(context) {
    const { claim, sale } = await saleInput(context);
    Object.assign(context.values, sale);
    return {
      before: [{ name: 'membership_sale_claims', values: claim }],
      insertDenial: { code: '23514', constraint_name: 'membership_sales_stale_rate' },
      serverColumns: ['sold_at'],
    };
  },
  async lead_payment_attempts({ parent, values }) {
    const branch = await parent('branches');
    const agent = await parent('user', { role: 'agent', branch_id: branch.id });
    const lead = await parent('member_leads', {
      branch_id: branch.id,
      agent_id: agent.id,
      status: 'payment_pending',
    });
    const sale = await parent('membership_sales', { lead_id: lead.id });
    Object.assign(values, {
      lead_id: lead.id,
      sale_id: sale.id,
      method: 'cash',
      status: 'pending',
      amount: sale.amount_mkd_minor,
      currency: sale.rate_quote,
    });
  },
  async membership_sale_claims(context) {
    const { claim, sale } = await saleInput(context);
    Object.assign(context.values, claim);
    return {
      identity: ['tenant_id', 'operation_key'],
      after: [{ name: 'membership_sales', values: sale }],
    };
  },
  async membership_ledger_entries(context) {
    const { claim, sale } = await saleInput(context);
    Object.assign(context.values, {
      sale_id: sale.id,
      amount_mkd_minor: sale.amount_mkd_minor,
      kind: 'charge',
    });
    return {
      identity: ['tenant_id', 'sale_id', 'kind', 'amount_mkd_minor'],
      before: [
        { name: 'membership_sale_claims', values: claim },
        { name: 'membership_sales', values: sale },
      ],
      triggered: true,
      serverColumns: ['id'],
    };
  },
};
