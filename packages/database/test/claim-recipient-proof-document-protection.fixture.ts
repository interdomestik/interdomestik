import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';

import { restricted, type Connection } from './claim-correspondence.fixture';
import { docs, staff } from './claim-recipient-proof-sql.fixture';

const versionRequired =
  'Product code that may change or remove a document row needs a chosen document version in the proof command.';

async function assertPrivileges(sql: postgres.Sql | postgres.TransactionSql, role: string) {
  const [privileges] = await sql`
    select has_table_privilege(${role}, 'public.claim_documents', 'DELETE') as can_delete,
           has_table_privilege(${role}, 'public.claim_documents', 'TRUNCATE') as can_truncate,
           array(select attname::text from pg_attribute
                 where attrelid = 'public.claim_documents'::regclass
                   and attnum > 0 and not attisdropped
                   and has_column_privilege(${role}, attrelid, attnum, 'UPDATE')
                 order by attname) as updatable_columns`;
  assert.deepEqual(
    privileges,
    { can_delete: false, can_truncate: false, updatable_columns: ['id'] },
    versionRequired
  );
}

async function proveGrantDrift({ admin, runtime, role }: Connection) {
  await assertPrivileges(runtime, role);
  const rolledBack = new Error('Roll back the test grant');
  await assert.rejects(
    admin.begin(async tx => {
      await tx`grant update (name) on public.claim_documents to ${tx(role)}`;
      // Node adds the difference of the two values below the message.
      await assert.rejects(
        assertPrivileges(tx, role),
        error =>
          error instanceof assert.AssertionError &&
          error.message.startsWith(versionRequired) &&
          isDeepStrictEqual(error.actual, {
            can_delete: false,
            can_truncate: false,
            updatable_columns: ['id', 'name'],
          })
      );
      throw rolledBack;
    }),
    error => error === rolledBack
  );
  await assertPrivileges(runtime, role);
}

export async function proveManifestDocumentProtection(
  connections: Connection,
  documentId: string,
  correspondenceId: string
) {
  const { admin, runtime } = connections;
  const snapshot = () => admin`
    select to_jsonb(d) as document, to_jsonb(f) as manifest
    from public.claim_correspondence_dispatch_files f
    join public.claim_documents d
      on (d.tenant_id, d.claim_id, d.id) = (f.tenant_id, f.claim_id, f.document_id)
    where f.correspondence_id = ${correspondenceId} and f.document_id = ${documentId}`;
  const before = [...(await snapshot())];
  assert.equal(before.length, 1);

  async function denied(operation: () => Promise<unknown>, code: string) {
    await assert.rejects(operation, { code }, versionRequired);
    assert.deepEqual([...(await snapshot())], before, versionRequired);
  }

  function runtimeDenied(write: (tx: postgres.TransactionSql) => Promise<unknown>, code = '42501') {
    return denied(
      () =>
        restricted(runtime, async tx => {
          await staff(tx);
          return write(tx);
        }),
      code
    );
  }

  const drizzleDelete = drizzle.mock().delete(docs).where(eq(docs.id, documentId)).toSQL();
  assert.deepEqual(drizzleDelete.params, [documentId]);
  await runtimeDenied(tx => tx`delete from public.CLAIM_DOCUMENTS where id = ${documentId}`);
  await runtimeDenied(tx => tx.unsafe(drizzleDelete.sql, [documentId]));
  await runtimeDenied(
    tx => tx`update public.claim_documents set name = 'New name' where id = ${documentId}`
  );
  await runtimeDenied(
    tx => tx`update public.claim_documents set file_path = 'other.pdf' where id = ${documentId}`
  );
  await runtimeDenied(
    tx => tx`update public.claim_documents set bucket = 'other' where id = ${documentId}`
  );
  await runtimeDenied(
    tx => tx`update public.claim_documents set file_size = file_size + 1 where id = ${documentId}`
  );
  await runtimeDenied(
    tx => tx`update public.claim_documents set file_type = 'text/plain' where id = ${documentId}`
  );
  await runtimeDenied(
    tx => tx`update public.claim_documents set id = 'other' where id = ${documentId}`,
    '23514'
  );
  await runtimeDenied(tx => tx`truncate public.claim_documents`);
  await proveGrantDrift(connections);
  await denied(
    () => admin`update public.claim_documents set bucket = 'other' where id = ${documentId}`,
    'P1203'
  );
  await denied(
    () => admin`update public.claim_documents set file_path = 'other.pdf' where id = ${documentId}`,
    'P1203'
  );
}
