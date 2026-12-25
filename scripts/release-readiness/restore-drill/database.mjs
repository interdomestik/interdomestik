// Restore drill: every statement of the drill, on a client that the guarded factory opened (R-13).
import { setTimeout as pause } from 'node:timers/promises';

import { provisionE2eRuntimeRole } from '../../e2e-runtime-role.mjs';

const START_LIMIT_MS = 120_000;

export async function untilReady(open, started = Date.now()) {
  try {
    const [row] = await open(client => client`select pg_is_in_recovery() as recovering`);
    if (!row.recovering) return;
  } catch (error) {
    if (Date.now() - started > START_LIMIT_MS) throw error;
  }
  if (Date.now() - started > START_LIMIT_MS) throw new Error('The server did not become ready');
  await pause(500);
  await untilReady(open, started);
}

/** Runs the task on one item after the other: the next starts only when the one before is done. */
async function inTurn(items, task, index = 0) {
  if (index >= items.length) return;
  await task(items[index]);
  await inTurn(items, task, index + 1);
}

/** The restricted login that tenant queries use; the restored server must bring it back. */
export const createTenantLogin = adminUrl => provisionE2eRuntimeRole({ adminUrl });

/** The drill's own ledger: a payment is confirmed once, by its reference. */
export async function createLedger(client) {
  await client.unsafe(`
    create schema restore_drill;
    create table restore_drill.payment (
      reference text primary key,
      amount_minor integer not null check (amount_minor > 0),
      document_key text not null unique,
      document_sha256 text not null,
      confirmed_at timestamptz not null default clock_timestamp()
    )`);
}

/** Enters a payment; an entry that exists already changes nothing. Returns the rows added. */
export async function confirmPayment(client, payment) {
  const rows = await client`
    insert into restore_drill.payment (reference, amount_minor, document_key, document_sha256)
    values (${payment.reference}, ${payment.amountMinor}, ${payment.documentKey},
      ${payment.documentSha256})
    on conflict (reference) do nothing
    returning reference`;
  return rows.length;
}

export async function confirmAll(client, payments) {
  let added = 0;
  await inTurn(payments, async payment => {
    added += await confirmPayment(client, payment);
  });
  return added;
}

/** Every payment with every field that a receipt proves. */
export const readLedger = client => client`
  select reference, amount_minor as "amountMinor", document_key as "documentKey",
    document_sha256 as "documentSha256"
  from restore_drill.payment order by reference`;

/** Asks until the log segment is archived, at most `attempts` times. */
async function untilShipped(client, segment, attempts) {
  if (attempts === 0) throw new Error('The log with the wrong statement was not shipped');
  const [{ shipped }] = await client`
    select coalesce(last_archived_wal >= ${segment}, false) as shipped from pg_stat_archiver`;
  if (shipped) return;
  await pause(500);
  await untilShipped(client, segment, attempts - 1);
}

/** The second scenario: a wrong statement by an operator, committed and shipped. */
export async function operatorError(client) {
  const [{ before }] = await client`select clock_timestamp()::text as before`;
  await pause(1_000);
  await client`delete from restore_drill.payment`;
  const [{ segment }] = await client`select pg_walfile_name(pg_switch_wal()) as segment`;
  await untilShipped(client, segment, 120);
  return before;
}

/** Row count and content digest of every application table and of the migration ledger. */
export async function tableDigests(client) {
  const tables = await client`
    select n.nspname as schema, c.relname as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'drizzle') and c.relkind = 'r' order by 1, 2`;
  const digests = {};
  await inTurn(tables, async ({ schema, name }) => {
    const [row] = await client`
      select count(*)::int as rows,
        md5(coalesce(string_agg(md5(t::text), '' order by md5(t::text)), '')) as digest
      from ${client(schema)}.${client(name)} t`;
    digests[`${schema}.${name}`] = { rows: row.rows, digest: row.digest };
  });
  return digests;
}

/** The restricted login after the restore: claims it sees without a tenant and with one. */
export async function tenantAccess(client, tenant) {
  const [{ hidden }] = await client`select count(*)::int as hidden from public.claim`;
  const seen = await client.begin(async transaction => {
    await transaction`select set_config('app.current_tenant_id', ${tenant}, true),
      set_config('app.current_access_tenant_id', ${tenant}, true)`;
    const [{ visible }] = await transaction`select count(*)::int as visible from public.claim`;
    return visible;
  });
  return { withoutTenant: hidden, withTenant: seen };
}
