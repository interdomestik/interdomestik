import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  inspectMigrationLedgerCatalog,
  resolveLedgerOwner,
  type LedgerOwner,
} from '../src/migration-ledger-catalog';
import type { LedgerCatalogProbe, LedgerSql } from '../src/migration-ledger-contracts';

const executor = { name: 'executor', oid: '42' };
const reader = { name: 'reader', oid: '43' };
const rejected = { code: 'MIGRATION_LEDGER_OWNER_REJECTED' };
const catalog = {
  schema_count: 1,
  table_count: 1,
  sequence_count: 1,
  current_role_oid: reader.oid,
  schema_owner_oid: executor.oid,
  schema_owner_name: executor.name,
  table_owner_oid: executor.oid,
  sequence_owner_oid: executor.oid,
  schema_acl_ok: true,
  table_acl_ok: true,
  sequence_acl_ok: true,
  table_shape_ok: true,
} satisfies LedgerCatalogProbe;

function session(
  changes: Partial<LedgerCatalogProbe> = {},
  roles: LedgerOwner[] = [reader, executor]
) {
  return ((parts: TemplateStringsArray) => {
    assert.equal(parts.length, 1);
    if (parts[0].includes('pg_catalog.pg_namespace'))
      return Promise.resolve([{ ...catalog, ...changes }]);
    assert.match(parts[0], /pg_catalog\.pg_roles/u);
    return Promise.resolve(roles);
  }) as unknown as LedgerSql;
}

test('ledger roles must match the executor name and OID on the same row', async () => {
  assert.equal(await resolveLedgerOwner(session(), executor), executor.oid);
  await assert.rejects(resolveLedgerOwner(session({}, []), executor), rejected);
  await assert.rejects(resolveLedgerOwner(session(), { ...executor, oid: reader.oid }), rejected);
});

test('an absent ledger still requires a matching pinned role during readback', async () => {
  const absent = {
    schema_count: 0,
    table_count: 0,
    sequence_count: 0,
    schema_owner_oid: null,
    schema_owner_name: null,
    table_owner_oid: null,
    sequence_owner_oid: null,
    schema_acl_ok: null,
    table_acl_ok: null,
    sequence_acl_ok: null,
    table_shape_ok: null,
  };
  assert.equal(await inspectMigrationLedgerCatalog(session(absent), executor), 'schema_absent');
  await assert.rejects(
    inspectMigrationLedgerCatalog(session(absent, [reader]), executor),
    rejected
  );
});

test('ledger ownership defaults to the current role and binds readback to the executor', async () => {
  const own = session({ current_role_oid: executor.oid });
  assert.equal(await inspectMigrationLedgerCatalog(own), 'table_present');
  await assert.rejects(inspectMigrationLedgerCatalog(session()), rejected);
  assert.equal(await inspectMigrationLedgerCatalog(session(), executor), 'table_present');
  for (const drift of [
    { schema_owner_name: reader.name },
    { schema_owner_oid: reader.oid },
    { table_owner_oid: reader.oid },
    { sequence_owner_oid: reader.oid },
  ]) {
    await assert.rejects(inspectMigrationLedgerCatalog(session(drift), executor), rejected);
  }
});
