import { runSequentially } from './in-order';
import { quoteIdentifier, TEST_DB_ROLE } from './rls-test-connection';

type Query = (text: string) => Promise<readonly Record<string, unknown>[]>;
type Grant =
  | { kind: 'table'; privilege: 'select' | 'insert'; table: string }
  | { kind: 'column'; privilege: 'select' | 'update'; table: string; column: string };

/**
 * The information request commands write the member's and the assignee's in-app notice in their
 * own transaction: they lock the recipient user row and insert the inbox row and its preview flag.
 * Grants only what the shared restricted role lacks and returns a cleanup revoking exactly that;
 * the `test:rls` suites share the role.
 */
const GRANTS: readonly Grant[] = [
  { kind: 'table', privilege: 'select', table: 'user' },
  { kind: 'column', privilege: 'update', table: 'user', column: 'id' },
  { kind: 'table', privilege: 'insert', table: 'notifications' },
  { kind: 'column', privilege: 'select', table: 'notifications', column: 'id' },
  { kind: 'table', privilege: 'select', table: 'notification_preview_restrictions' },
  { kind: 'table', privilege: 'insert', table: 'notification_preview_restrictions' },
];

function target(grant: Grant) {
  const table = `public.${quoteIdentifier(grant.table)}`;
  return grant.kind === 'table'
    ? `${grant.privilege} on table ${table}`
    : `${grant.privilege} (${quoteIdentifier(grant.column)}) on table ${table}`;
}

function heldQuery(grant: Grant) {
  const role = `'${TEST_DB_ROLE.replaceAll("'", "''")}'`;
  const table = `'public.${quoteIdentifier(grant.table).replaceAll("'", "''")}'`;
  return grant.kind === 'table'
    ? `select has_table_privilege(${role}, ${table}, '${grant.privilege}') as held`
    : `select has_column_privilege(${role}, ${table}, '${grant.column}', '${grant.privilege}') as held`;
}

export async function grantInformationRequestNotificationPrivileges(
  query: Query
): Promise<() => Promise<void>> {
  const role = quoteIdentifier(TEST_DB_ROLE);
  const added: Grant[] = [];
  const revoke = () =>
    runSequentially([...added].reverse(), async grant => {
      await query(`revoke ${target(grant)} from ${role}`);
    });
  try {
    await runSequentially(GRANTS, async grant => {
      const [state] = await query(heldQuery(grant));
      if (state?.held === true) return;
      await query(`grant ${target(grant)} to ${role}`);
      added.push(grant);
    });
  } catch (error) {
    await revoke();
    throw error;
  }
  return revoke;
}
