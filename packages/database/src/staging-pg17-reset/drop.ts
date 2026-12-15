import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { inspectMigrationLedgerCatalog } from '../migration-ledger-catalog';
import { runSequentially } from '../release-sponsor-sequence';
import { asRoutineOwner, dropResetRuntime, readRoutineAuthority } from './authority';
import { requireClosureRemoved, type readResetClosure } from './closure';
import { executor, refuse } from './contract';
import type { Root } from './inventory';

async function dropRoots(sql: Session, roots: readonly Root[]) {
  const dropKind = {
    v: 'VIEW',
    r: 'TABLE',
    S: 'SEQUENCE',
    f: 'FUNCTION',
    e: 'TYPE',
    n: 'SCHEMA',
  } as const;
  const identifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

  function rootName(root: Root) {
    if (root.kind === 'n') return identifier(root.name);
    const name = `${root.schema}.${identifier(root.name)}`;
    return root.kind === 'f' ? `${name}(${root.identity})` : name;
  }

  const [root] = roots;
  const drop = async () => {
    await sql.unsafe(`DROP ${dropKind[root.kind]} ${roots.map(rootName).join(', ')} RESTRICT`);
  };
  if (root.owner === executor) await drop();
  else await asRoutineOwner(sql, root.owner, drop);
  if (root.schema === 'drizzle') {
    const expected = root.kind === 'n' ? 'schema_absent' : 'table_absent';
    if ((await inspectMigrationLedgerCatalog(sql)) !== expected) refuse('CATALOG_DRIFT');
  }
}

export async function dropResetObjects(
  sql: Session,
  closure: Awaited<ReturnType<typeof readResetClosure>>,
  runtimeOid: string,
  originalRoutineAuthority: string
) {
  await runSequentially(closure.steps, async step => {
    if ('roots' in step) await dropRoots(sql, step.roots);
    else await sql.unsafe(step.detach);
  });
  await requireClosureRemoved(sql, closure);
  await dropResetRuntime(sql, runtimeOid);
  if ((await readRoutineAuthority(sql)) !== originalRoutineAuthority) refuse('AUTHORITY_REFUSED');
}
