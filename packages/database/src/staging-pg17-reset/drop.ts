import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { inspectMigrationLedgerCatalog } from '../migration-ledger-catalog';
import { asRoutineOwner, dropResetRuntime, readRoutineAuthority, routineOwners } from './authority';
import { requireClosureRemoved, type readResetClosure } from './closure';
import { executor, refuse } from './contract';
import type { Root } from './inventory';

const dropKind = { v: 'VIEW', r: 'TABLE', S: 'SEQUENCE', f: 'FUNCTION', e: 'TYPE' } as const;
const identifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

function rootName(root: Root) {
  const name = `public.${identifier(root.name)}`;
  return root.kind === 'f' ? `${name}(${root.identity})` : name;
}

async function dropRoots(
  sql: Session,
  roots: readonly Root[],
  kind: Root['kind'],
  owner = executor
) {
  const names = roots.filter(root => root.kind === kind && root.owner === owner).map(rootName);
  if (names.length) await sql.unsafe(`DROP ${dropKind[kind]} ${names.join(', ')} RESTRICT`);
}

async function dropResetLedger(sql: Session) {
  await sql`DROP TABLE drizzle.__drizzle_migrations RESTRICT`;
  if ((await inspectMigrationLedgerCatalog(sql)) !== 'table_absent') refuse('CATALOG_DRIFT');
  await sql`DROP SCHEMA drizzle RESTRICT`;
  if ((await inspectMigrationLedgerCatalog(sql)) !== 'schema_absent') refuse('CATALOG_DRIFT');
}

export async function dropResetObjects(
  sql: Session,
  roots: readonly Root[],
  closure: Awaited<ReturnType<typeof readResetClosure>>,
  runtimeOid: string,
  originalRoutineAuthority: string
) {
  await dropRoots(sql, roots, 'v');
  // One RESTRICT statement permits FKs between named targets without deleting an unlisted table.
  await dropRoots(sql, roots, 'r');
  for (const owner of routineOwners)
    await asRoutineOwner(sql, owner, () => dropRoots(sql, roots, 'f', owner));
  await dropRoots(sql, roots, 'f');
  await dropRoots(sql, roots, 'S');
  await dropRoots(sql, roots, 'e');
  await dropResetLedger(sql);
  await requireClosureRemoved(sql, closure);
  await dropResetRuntime(sql, runtimeOid);
  if ((await readRoutineAuthority(sql)) !== originalRoutineAuthority) refuse('AUTHORITY_REFUSED');
}
