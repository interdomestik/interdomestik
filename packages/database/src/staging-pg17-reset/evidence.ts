import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import type { LedgerOwner } from '../migration-ledger-catalog';
import { verifiedReleaseLedger } from '../release-journal-ledger';
import { runSequentially } from '../release-sponsor-sequence';
import type { Pg17FreshJournal } from '../staging-pg17-fresh-release';
import { readRoutineAuthority, readRuntimeAuthority } from './authority';
import { readResetCatalog } from './catalog';
import { readResetClosure } from './closure';
import { refuse, seal, type ResetEvidence } from './contract';
import { readResetRoots, requireReviewedOwners, type Table } from './inventory';
import { readResetProvenance } from './provenance';

type SequenceState = { value: string; called: boolean };

export async function readLedgerSeal(
  sql: Session,
  journal: Pg17FreshJournal,
  count: number,
  owner?: LedgerOwner
) {
  const rows = await verifiedReleaseLedger(sql, journal.migrations.slice(0, count), owner).catch(
    () => refuse('LEDGER_DRIFT')
  );
  if (rows.length !== count) refuse('LEDGER_DRIFT');
  const [sequence] = await sql<SequenceState[]>`
    SELECT last_value::text AS value,is_called AS called FROM drizzle.__drizzle_migrations_id_seq`;
  return seal([rows, sequence]);
}

export async function readApplicationSequences(sql: Session) {
  const names = await sql<{ name: string }[]>`
    SELECT c.relname AS name FROM pg_catalog.pg_class c
    WHERE c.relnamespace='public'::regnamespace AND c.relkind='S'
    ORDER BY c.relname COLLATE "C"`;
  const states: [string, SequenceState][] = [];
  await runSequentially(names, async ({ name }) => {
    const [state] = await sql<SequenceState[]>`
      SELECT last_value::text AS value,is_called AS called FROM public.${sql(name)}`;
    states.push([name, state]);
  });
  return states;
}

export async function readResetEvidence(
  sql: Session,
  tables: readonly Table[],
  journal: Pg17FreshJournal,
  count: number,
  secret: Uint8Array,
  owner?: LedgerOwner
) {
  const roots = await readResetRoots(sql);
  if (!owner) requireReviewedOwners(roots);
  const closure = await readResetClosure(sql, roots, owner);
  if (owner) requireReviewedOwners(roots);
  const routineAuthority = await readRoutineAuthority(sql, owner);
  const runtime = await readRuntimeAuthority(sql, closure, owner);
  const provenance = await readResetProvenance(
    sql,
    tables.filter(t => t.schema !== 'drizzle'),
    secret
  );
  const evidence: ResetEvidence = {
    tables: seal(tables),
    catalog: await readResetCatalog(sql, true),
    closure: closure.digest,
    authority: seal([routineAuthority, runtime.digest]),
    preserved: await readResetCatalog(sql, false),
    data: seal([provenance.seal, await readApplicationSequences(sql)]),
    ledger: await readLedgerSeal(sql, journal, count, owner),
  };
  return { evidence, closure, routineAuthority, runtimeOid: runtime.oid };
}

export function requireApprovedEvidence(observed: ResetEvidence, approved: ResetEvidence) {
  if (observed.data !== approved.data) refuse('DATA_DRIFT');
  if (observed.ledger !== approved.ledger) refuse('LEDGER_DRIFT');
  if (observed.authority !== approved.authority) refuse('AUTHORITY_REFUSED');
  if (observed.preserved !== approved.preserved) refuse('PRESERVATION_DRIFT');
  if (
    observed.catalog !== approved.catalog ||
    observed.closure !== approved.closure ||
    observed.tables !== approved.tables
  )
    refuse('CATALOG_DRIFT');
}
