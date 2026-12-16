import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { sql } from 'drizzle-orm';
import type { LedgerOwner } from '../migration-ledger-catalog';
import { readReleaseJournal, verifiedReleaseLedger } from '../release-journal-ledger';
import { firstBuildBaseline, type BaselineSnapshot, type PinnedTable } from './baseline';
import { CLAIM_VERSION, type BaselineResult, type FirstBuildDecision } from './codes';
import { readFirstBuildSchema } from './fingerprint';
import type { SeedTransaction } from './index';
import { checkWriterSession, readFirstBuildRelationInventory } from './session-checks';

const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));

export function ledgerSql(tx: SeedTransaction) {
  return (strings: TemplateStringsArray, ...values: unknown[]) =>
    tx.execute(sql(strings, ...values));
}

async function hasFullJournal(tx: SeedTransaction, owner?: LedgerOwner) {
  try {
    const journal = readReleaseJournal(migrationsFolder);
    // The release verifier uses only the callable portion of the reserved SQL handle.
    const rows = await verifiedReleaseLedger(
      ledgerSql(tx) as unknown as Parameters<typeof verifiedReleaseLedger>[0],
      journal,
      owner
    );
    return rows.length === journal.length;
  } catch {
    return false;
  }
}

async function hasRows(tx: SeedTransaction, relation: string) {
  const [row] = await tx.execute<{ present: boolean }>(sql`
    select exists (select 1 from public.${sql.identifier(relation)}) as present
  `);
  if (typeof row?.present !== 'boolean') throw new Error('Missing table presence result');
  return row.present;
}

export async function readPinnedRows(
  tx: SeedTransaction,
  relation: string,
  pinned: Pick<PinnedTable, 'key' | 'timestamps' | 'uuids'>
) {
  const projection = [...pinned.timestamps, ...pinned.uuids].map(column => sql`${column}::text`);
  const timestamps = pinned.timestamps.map(
    column => sql`fixture.${sql.identifier(column)}::timestamptz`
  );
  const uuids = pinned.uuids.map(column => sql`fixture.${sql.identifier(column)}::text`);
  const key = pinned.key.map(column => sql`fixture.${sql.identifier(column)} collate "C"`);
  const validTime = timestamps.map(
    time => sql`isfinite(${time}) and ${time} <= transaction_timestamp()`
  );
  return await tx.execute<{
    projection: unknown;
    times: (string | null)[];
    ids: (string | null)[];
    valid_time: boolean;
  }>(sql`
    select to_jsonb(fixture) - array[${sql.join(projection, sql`, `)}]::text[] as projection,
      to_jsonb(array[${sql.join(
        timestamps.map(time => sql`(${time})::text`),
        sql`, `
      )}]::text[]) as times,
      to_jsonb(array[${sql.join(uuids, sql`, `)}]::text[]) as ids,
      ${sql.join([sql`true`, ...validTime], sql` and `)} as valid_time
    from public.${sql.identifier(relation)} as fixture order by ${sql.join(key, sql`, `)}
  `);
}

type PinnedRow = Awaited<ReturnType<typeof readPinnedRows>>[number];
type PinnedRowState = { migrationTime?: string; ids: Set<string> };

function validatePinnedRow(row: PinnedRow, state: PinnedRowState): boolean {
  if (!Array.isArray(row.times) || !Array.isArray(row.ids) || row.valid_time !== true) return false;
  for (const time of row.times) {
    if (!time || (state.migrationTime !== undefined && time !== state.migrationTime)) return false;
    state.migrationTime = time;
  }
  for (const id of row.ids) {
    if (
      !id ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
      state.ids.has(id)
    ) {
      return false;
    }
    state.ids.add(id);
  }
  return true;
}

async function comparePinnedRows(
  tx: SeedTransaction,
  tables: BaselineSnapshot['tables'],
  inventory: Awaited<ReturnType<typeof readFirstBuildRelationInventory>>
): Promise<BaselineResult> {
  const state: PinnedRowState = { ids: new Set() };
  for (const [name, pinned] of Object.entries(tables)) {
    const differs = { baseline: false, reason: 'pinned-rows-differ', detail: name } as const;
    if (
      !inventory.some(relation => relation.relname === name && relation.relkind === pinned.relkind)
    )
      return differs;
    const rows = await readPinnedRows(tx, name, pinned);
    if (
      !isDeepStrictEqual(
        rows.map(row => row.projection),
        pinned.rows
      )
    )
      return differs;
    for (const row of rows) {
      if (!validatePinnedRow(row, state)) return differs;
    }
  }
  return { baseline: true };
}

// The optional snapshot supports read-only comparison. The writing entry always uses the reviewed pins.
export function classifyJournalBaseline(
  tx: SeedTransaction,
  expected: BaselineSnapshot = firstBuildBaseline
): Promise<BaselineResult> {
  return classifyBaseline(tx, expected);
}

export async function classifyReadOnlyJournalBaseline(
  tx: SeedTransaction,
  owner: LedgerOwner
): Promise<BaselineResult> {
  const [state] = await tx.execute<{ allowed: boolean }>(sql`
    select current_setting('transaction_read_only') = 'on'
      and current_user = session_user and current_user::text <> ${owner.name} as allowed
  `);
  if (state?.allowed !== true) return { baseline: false, reason: 'inventory-failed' } as const;
  return await classifyBaseline(tx, firstBuildBaseline, owner);
}

async function classifyBaseline(
  tx: SeedTransaction,
  expected: BaselineSnapshot,
  owner?: LedgerOwner
): Promise<BaselineResult> {
  try {
    const reason = await checkWriterSession(tx);
    if (reason) return { baseline: false, reason };
    if (!(await hasFullJournal(tx, owner)))
      return { baseline: false, reason: 'ledger-not-full-journal' };

    const { major, fingerprint } = await readFirstBuildSchema(tx);
    if (major === undefined || expected.fingerprints[major] !== fingerprint) {
      return { baseline: false, reason: 'schema-differs' };
    }
    const inventory = await readFirstBuildRelationInventory(tx);
    for (const { relname, relkind } of inventory) {
      if (
        (relkind === 'r' || relkind === 'p') &&
        !Object.hasOwn(expected.tables, relname) &&
        (await hasRows(tx, relname))
      ) {
        return { baseline: false, reason: 'unexpected-rows', detail: relname };
      }
    }
    return await comparePinnedRows(tx, expected.tables, inventory);
  } catch (error) {
    return inventoryFailure(error);
  }
}

function inventoryFailure(error: unknown): BaselineResult {
  const original = error instanceof Error ? (error.cause ?? error) : error;
  if (original && typeof original === 'object' && 'code' in original) {
    const code = original.code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/u.test(code)) {
      return { baseline: false, reason: 'inventory-failed', sqlState: code };
    }
  }
  return { baseline: false, reason: 'inventory-failed' };
}

async function readReceiptVersion(tx: SeedTransaction) {
  const [receipt] = await tx.execute<{ version: string }>(sql`
    select version from public.seed_meta where id = 1
  `);
  return receipt?.version;
}

export async function decideGoldenNoReset(
  tx: SeedTransaction,
  expected?: BaselineSnapshot
): Promise<FirstBuildDecision> {
  try {
    const reason = await checkWriterSession(tx);
    if (reason) return { action: 'block', reason };
    const version = await readReceiptVersion(tx);
    if (version === CLAIM_VERSION) return { action: 'block', reason: 'first-build-incomplete' };
    const users = await hasRows(tx, 'user');
    if (version !== undefined) {
      return users
        ? { action: 'skip', reason: 'receipt-present' }
        : { action: 'block', reason: 'receipt-without-users' };
    }
    if (!users && !(await hasRows(tx, 'tenants'))) {
      return { action: 'block', reason: 'not-journal-baseline' };
    }
    const result = await classifyJournalBaseline(tx, expected);
    if (result.baseline) return { action: 'first-build' };
    return { action: 'block', reason: result.reason, detail: result.detail };
  } catch {
    return { action: 'block', reason: 'inventory-failed' };
  }
}
