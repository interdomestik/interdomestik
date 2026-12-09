import assert from 'node:assert/strict';
import test from 'node:test';
import { withDisposableClient } from '../src/disposable-client';
import { documentInput, foreignTenant, insertDocument } from './claim-correspondence.fixture';
import { scratchServerMissing } from './pg/scratch-database';
import { credential, runtime, withMigrationOwner } from './runtime-grants-fixture';
import {
  asActor,
  evidenceInput,
  insertEvidence,
  seedVehicleEvidence,
} from './vehicle-transition-evidence.fixture';

const currentDigest = (id: string) => `select 'document-sha256:' || encode(sha256(convert_to(
  jsonb_build_array(d.id, d.tenant_id, d.claim_id, d.bucket, d.file_path, d.file_type, d.file_size,
    d.name, d.category::text, d.classification, d.uploaded_by, d.created_at)::text, 'UTF8')), 'hex') as digest
  from claim_documents d where d.id = '${id}'`;

test('a changed document fact revokes the active vehicle proof for good and audits it', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withMigrationOwner('late', async (owner, admin, url, password) => {
    const fixture = await seedVehicleEvidence(admin);
    const newDocument = () => insertDocument(admin, documentInput(fixture.claim));
    const witness = async (login: Parameters<typeof asActor>[0], documentId: string) => {
      const input = evidenceInput(fixture, { source_document_id: documentId });
      await asActor(login, tx => insertEvidence(tx, input));
      return input.id;
    };
    const stateOf = async (id: string) => {
      const [row] = await admin`select evidence_status as status, reference_id as digest
        from claim_transition_evidence where id = ${id}`;
      return { ...row };
    };
    const revocations = (id: string) =>
      admin`select tenant_id, actor_id, actor_role, action, entity_id, metadata from audit_log
        where metadata ->> 'evidenceId' = ${id} and action = 'claim.vehicle_transition_evidence_revoked'`;
    // One active witness per kind and case: each test starts from a case without active proof.
    t.afterEach(async () => {
      await admin`update claim_transition_evidence set evidence_status = 'revoked'
        where claim_id = ${fixture.claim.id} and evidence_status <> 'revoked'`;
    });
    await withDisposableClient(
      credential(url, runtime, password),
      { applicationName: 'vehicle_transition_evidence_document_change_proof', max: 2 },
      async login => {
        await t.test(
          'changing a covered fact revokes the proof and restoring it does not revive it',
          async () => {
            const document = await newDocument();
            const id = await witness(login, document.id);
            const original = await stateOf(id);
            assert.equal(original.status, 'reviewed');
            await admin`update claim_documents set file_size = file_size + 1 where id = ${document.id}`;
            assert.equal((await stateOf(id)).status, 'revoked');
            const [audit, ...rest] = await revocations(id);
            assert.equal(rest.length, 0);
            assert.equal(audit.entity_id, fixture.claim.id);
            assert.equal(audit.actor_id, null);
            assert.equal(audit.actor_role, 'system');
            assert.deepEqual(audit.metadata, {
              evidenceId: id,
              kind: 'vehicle_valuation_delta',
              reason: 'source_document_changed',
              documentId: document.id,
            });
            await admin`update claim_documents set file_size = ${document.file_size} where id = ${document.id}`;
            const [{ digest }] = await admin.unsafe(currentDigest(document.id));
            assert.equal(
              digest,
              original.digest,
              'the restored fact reproduces the reviewed digest, so only the persisted revocation protects'
            );
            assert.equal((await stateOf(id)).status, 'revoked');
            assert.equal(
              (await revocations(id)).length,
              1,
              'restoring writes no second revocation'
            );
            // A new review is possible and is a new row at the (equal) current digest.
            const again = await witness(login, document.id);
            assert.notEqual(again, id);
            assert.deepEqual(await stateOf(again), { status: 'reviewed', digest });
          }
        );
        for (const [column, change] of [
          ['file_size', 'file_size = file_size + 7'],
          ['name', "name = 'Renamed scan'"],
          ['file_type', "file_type = 'image/png'"],
          ['created_at', "created_at = created_at + interval '1 minute'"],
          ['category', "category = 'legal'"],
        ]) {
          await t.test(
            `a change of ${column} revokes both vehicle kinds that name the document`,
            async () => {
              const document = await newDocument();
              const valuation = await witness(login, document.id);
              const consentInput = evidenceInput(fixture, {
                source_document_id: document.id,
                evidence_type: 'service_consent',
                evidence_status: 'signed',
              });
              await asActor(login, tx => insertEvidence(tx, consentInput));
              await admin.unsafe(
                `update claim_documents set ${change} where id = '${document.id}'`
              );
              assert.equal((await stateOf(valuation)).status, 'revoked');
              assert.equal((await stateOf(consentInput.id)).status, 'revoked');
              assert.equal((await revocations(valuation)).length, 1);
              assert.equal((await revocations(consentInput.id)).length, 1);
            }
          );
        }
        await t.test('an update that changes no covered fact leaves the proof active', async () => {
          const document = await newDocument();
          const id = await witness(login, document.id);
          await admin`update claim_documents set file_size = file_size where id = ${document.id}`;
          assert.equal((await stateOf(id)).status, 'reviewed');
          assert.equal((await revocations(id)).length, 0);
        });
        await t.test('only proofs naming the changed document are revoked', async () => {
          const changed = await newDocument();
          const kept = await newDocument();
          const first = await witness(login, changed.id);
          const secondInput = evidenceInput(fixture, {
            source_document_id: kept.id,
            evidence_type: 'service_consent',
            evidence_status: 'signed',
          });
          await asActor(login, tx => insertEvidence(tx, secondInput));
          await admin`update claim_documents set name = 'Changed after review' where id = ${changed.id}`;
          assert.equal((await stateOf(first)).status, 'revoked');
          assert.equal((await stateOf(secondInput.id)).status, 'signed');
        });
        await t.test(
          'the definer is not executable by the runtime role and restores a different tenant context',
          async () => {
            const [{ execute }] = await login`select has_function_privilege(current_user,
              'public.vehicle_transition_document_change_fn()', 'EXECUTE') as execute`;
            assert.equal(execute, false);
            const document = await newDocument();
            const id = await witness(login, document.id);
            const kept = await owner.begin(async tx => {
              await tx`select set_config('app.current_access_tenant_id', ${foreignTenant}, true)`;
              await tx`update claim_documents set name = 'Context change' where id = ${document.id}`;
              const [{ tenant }] =
                await tx`select current_setting('app.current_access_tenant_id', true) as tenant`;
              return tenant;
            });
            assert.equal(
              kept,
              foreignTenant,
              'the earlier tenant context is restored, not cleared'
            );
            assert.equal((await stateOf(id)).status, 'revoked');
            assert.equal((await revocations(id)).length, 1);
          }
        );
        await t.test(
          'a writer without any evidence privilege still persists the invalidation of its change',
          async () => {
            const writer = 'vehicle_document_writer_proof';
            await admin.unsafe(`create role ${writer} nologin bypassrls`);
            try {
              await admin.unsafe(`grant usage on schema public to ${writer};
                grant select on all tables in schema public to ${writer};
                grant update (name) on public.claim_documents to ${writer};
                grant execute on all functions in schema public to ${writer}`);
              const document = await newDocument();
              const id = await witness(login, document.id);
              await admin.begin(async tx => {
                await tx.unsafe(`set local role ${writer}`);
                const [privileges] = await tx`select
                  has_table_privilege(current_user, 'public.claim_transition_evidence', 'UPDATE') as update,
                  has_table_privilege(current_user, 'public.audit_log', 'INSERT') as audit`;
                assert.deepEqual({ ...privileges }, { update: false, audit: false });
                await tx`update claim_documents set name = 'Writer rename' where id = ${document.id}`;
              });
              assert.equal((await stateOf(id)).status, 'revoked');
              assert.equal((await revocations(id)).length, 1);
            } finally {
              await admin.unsafe(`drop owned by ${writer}; drop role ${writer}`);
            }
          }
        );
        await t.test(
          'the forced relation does not stop the non-bypass migration owner from persisting the invalidation',
          async () => {
            const [{ bypass }] =
              await owner`select rolbypassrls as bypass from pg_roles where rolname = current_user`;
            assert.equal(bypass, false);
            const document = await newDocument();
            const id = await witness(login, document.id);
            const left = await owner.begin(async tx => {
              await tx`update claim_documents set name = 'Owner correction' where id = ${document.id}`;
              const [{ tenant }] =
                await tx`select coalesce(current_setting('app.current_access_tenant_id', true), '') as tenant`;
              return tenant;
            });
            assert.equal(left, '', 'the tenant context set for the statement is not left behind');
            assert.equal((await stateOf(id)).status, 'revoked');
            assert.equal((await revocations(id)).length, 1);
          }
        );
      }
    );
  });
});
