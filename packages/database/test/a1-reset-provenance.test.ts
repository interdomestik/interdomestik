import assert from 'node:assert/strict';
import test from 'node:test';
import type { MigrationExecutionSql as Session } from '../src/migration-execution-contracts';
import { compareResetProvenance, readResetProvenance } from '../src/staging-pg17-reset/provenance';

const secret = new Uint8Array(32).fill(1);
const table = { schema: 'public', name: 'fixture_rows', oid: '10001' };

function provenanceSession(beforeQuery?: (statement: string) => void): Session {
  const sql = (query: TemplateStringsArray | string | readonly string[]) => {
    if (typeof query === 'string' || !('raw' in query)) return query;
    const statement = query.join('?').trim();
    beforeQuery?.(statement);
    if (statement.startsWith('SET LOCAL ')) return Promise.resolve([]);
    if (statement.startsWith('SELECT c.relkind')) return Promise.resolve([{ allowed: true }]);
    if (statement.startsWith('SELECT a.attname'))
      return Promise.resolve([
        { name: 'id', type: 'integer', key_position: 1 },
        { name: 'value', type: 'text', key_position: null },
      ]);
    if (statement.startsWith('SELECT ROW('))
      return Promise.resolve([{ identity: '(42)', state: '(42,synthetic)' }]);
    assert.fail('Unexpected provenance query');
  };
  return sql as unknown as Session;
}

test('matches identical rows and seals after rebuilding the table with a different OID', async () => {
  const reference = await readResetProvenance(provenanceSession(), [table], secret);
  const rebuilt = { ...table, oid: '20002' };
  const observed = await readResetProvenance(provenanceSession(), [rebuilt], secret);

  assert.deepEqual(compareResetProvenance(reference.tables[0], observed.tables[0]), {
    status: 'MATCH',
    missing: 0,
    extra: 0,
    changed: 0,
    matchingRows: 1,
  });
  assert.equal(observed.seal, reference.seal);
});

test('redacts database errors from provenance settings, metadata and row reads', async () => {
  const statements = ['SET LOCAL ', 'SELECT c.relkind', 'SELECT a.attname', 'SELECT ROW('];
  for (const prefix of statements) {
    for (const [sqlState, code] of [
      ['42501', 'PROVENANCE_PRIVILEGE_DENIED'],
      ['XX000', 'PROVENANCE_READ_FAILED'],
    ]) {
      const sql = provenanceSession(statement => {
        if (statement.startsWith(prefix))
          throw Object.assign(new Error('synthetic-private-message'), {
            code: sqlState,
            detail: 'synthetic-private-detail',
            hint: 'synthetic-private-hint',
            where: 'synthetic-private-location',
          });
      });

      await assert.rejects(
        () => readResetProvenance(sql, [table], secret),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.equal(error.message, 'A1_RESET_' + code);
          assert.deepEqual(JSON.parse(JSON.stringify(error)), { code });
          assert.equal(error.cause, undefined);
          return true;
        }
      );
    }
  }
});
