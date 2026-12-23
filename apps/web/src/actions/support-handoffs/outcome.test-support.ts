import type { TenantTransaction } from '@interdomestik/database';
import * as schema from '@interdomestik/database/schema';
import { drizzle } from 'drizzle-orm/pg-proxy';

type Row = Record<string, unknown>;

/** The one handoff of tenant-1 and the people who may be named; all values are synthetic. */
export function createHandoffStore() {
  return {
    support_handoffs: [
      {
        id: 'handoff-1',
        tenant_id: 'tenant-1',
        branch_id: 'branch-1',
        staff_id: null as string | null,
        member_id: 'member-1',
        status: 'open',
        lifecycle_version: 2,
        public_response_version: 0,
      },
    ] as Row[],
    user: [
      { id: 'staff-1', tenant_id: 'tenant-1', branch_id: 'branch-1', role: 'staff' },
      { id: 'staff-2', tenant_id: 'tenant-1', branch_id: 'branch-1', role: 'staff' },
      { id: 'moved', tenant_id: 'tenant-1', branch_id: 'branch-2', role: 'staff' },
      { id: 'foreign', tenant_id: 'tenant-2', branch_id: 'branch-1', role: 'staff' },
      { id: 'manager-1', tenant_id: 'tenant-1', branch_id: 'branch-1', role: 'branch_manager' },
      { id: 'member-1', tenant_id: 'tenant-1', branch_id: 'branch-1', role: 'member' },
    ] as Row[],
  };
}

export type HandoffStore = ReturnType<typeof createHandoffStore>;
export type Write = Readonly<{ sql: string; params: unknown[] }>;

const NAME = /"([a-z_]+)"$/;

/** The rows that meet every `"table"."column" = $n` of the statement's own where clause. */
function matching(rows: Row[], sql: string, params: unknown[]) {
  const where = sql.split(/ where /)[1]?.split(/ (?:returning|limit|for|order by) /)[0];
  if (!where) throw new Error(`statement without a condition: ${sql}`);
  const conditions = [...where.matchAll(/"[a-z_]+"\."([a-z_]+)" = \$(\d+)/g)];
  const rest = where.replaceAll(/"[a-z_]+"\."[a-z_]+" = \$\d+/g, '').replaceAll(/and|[()\s]/g, '');
  if (!conditions.length || rest) throw new Error(`unread condition: ${where}`);
  return rows.filter(row =>
    conditions.every(([, column, index]) => row[column] === params[Number(index) - 1])
  );
}

function project(rows: Row[], list: string) {
  const columns = list.split(', ').map(column => NAME.exec(column.trim())?.[1]);
  return rows.map(row =>
    columns.map(column => (column ? (row[column] ?? null) : Date.UTC(2026, 11, 23)))
  );
}

/**
 * Runs the real domain statements against the store: Drizzle builds the SQL, and a row is found
 * only when every condition of that SQL holds for it. PostgreSQL's own row policies have their
 * separate proof (R-06).
 */
export function createHandoffTransaction(store: HandoffStore, writes: Write[]) {
  const answer = (sql: string, params: unknown[]): { rows: unknown[][] } => {
    if (sql.startsWith('insert')) {
      writes.push({ sql, params });
      return { rows: [] };
    }
    const rows = sql.includes('"support_handoffs"') ? store.support_handoffs : store.user;
    const found = matching(rows, sql, params);
    if (sql.startsWith('select'))
      return { rows: project(found, sql.slice(7, sql.indexOf(' from "'))) };
    if (found.length) writes.push({ sql, params });
    return { rows: project(found, sql.split(' returning ')[1]) };
  };
  const db = drizzle((sql, params) => new Promise(resolve => resolve(answer(sql, params))), {
    schema,
  });
  return db as unknown as TenantTransaction;
}
