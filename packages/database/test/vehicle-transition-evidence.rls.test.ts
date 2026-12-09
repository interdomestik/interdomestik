import assert from 'node:assert/strict';
import test from 'node:test';
import { withDisposableClient } from '../src/disposable-client';
import { foreignActor, foreignTenant, homeActor, homeTenant } from './claim-correspondence.fixture';
import { scratchServerMissing } from './pg/scratch-database';
import { credential, runtime, withMigrationOwner } from './runtime-grants-fixture';
import {
  asActor,
  branchManager,
  evidenceInput,
  insertEvidence,
  lead,
  otherStaff,
  rolledBack,
  seedVehicleEvidence,
} from './vehicle-transition-evidence.fixture';

test('production runtime vehicle evidence grants and tenant/actor refusals', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withMigrationOwner('late', async (owner, admin, url, password) => {
    const fixture = await seedVehicleEvidence(admin);
    for (const [name, change] of [
      [
        'disabled trigger',
        'alter table public.claim_transition_evidence disable trigger office_vehicle_transition_evidence_runtime_guard',
      ],
      [
        'disabled document change trigger',
        'alter table public.claim_documents disable trigger office_vehicle_transition_document_change',
      ],
      [
        'unforced evidence relation',
        'alter table public.claim_transition_evidence no force row level security',
      ],
      [
        'changed document change body',
        'create or replace function public.vehicle_transition_document_change_fn() returns trigger language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$ begin return null; end; $$',
      ],
      [
        'changed guard body',
        'create or replace function public.vehicle_transition_evidence_runtime_guard_fn() returns trigger language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$ begin return new; end; $$',
      ],
    ]) {
      await t.test(
        `provisioning refuses a ${name} and restores the original guard on rollback`,
        async () => {
          await assert.rejects(
            owner.begin(async tx => {
              await tx.unsafe(change);
              await tx`select public.interdomestik_apply_runtime_grants(${runtime})`;
            }),
            { message: 'Vehicle transition evidence runtime guard rejected' }
          );
          await owner`select public.interdomestik_apply_runtime_grants(${runtime})`;
        }
      );
    }
    await withDisposableClient(
      credential(url, runtime, password),
      {
        applicationName: 'vehicle_transition_evidence_proof',
        max: 2,
      },
      async login => {
        await t.test('only the named INSERT and revoke UPDATE columns are effective', async () => {
          const columns = await login<{ name: string; insert: boolean; update: boolean }[]>`
          select a.attname as name,
            has_column_privilege(current_user, a.attrelid, a.attnum, 'INSERT') as insert,
            has_column_privilege(current_user, a.attrelid, a.attnum, 'UPDATE') as update
          from pg_attribute a where a.attrelid = 'public.claim_transition_evidence'::regclass
            and a.attnum > 0 and not a.attisdropped order by a.attname`;
          assert.deepEqual(
            columns.filter(c => c.insert).map(c => c.name),
            [
              'claim_id',
              'evidence_status',
              'evidence_type',
              'id',
              'recorded_by_id',
              'source_document_id',
              'tenant_id',
            ]
          );
          assert.deepEqual(
            columns.filter(c => c.update).map(c => c.name),
            ['evidence_status', 'id']
          );
          const [row] =
            await login`select has_table_privilege(current_user, 'public.claim_transition_evidence', 'INSERT, UPDATE, DELETE, TRUNCATE') as wide,
          has_function_privilege(current_user, 'public.vehicle_transition_evidence_runtime_guard_fn()', 'EXECUTE') as execute`;
          assert.equal(row.wide, false);
          assert.equal(row.execute, false);
        });
        await t.test(
          'a direct runtime evidence write and its revocation each write their audit row',
          async () => {
            const witness = evidenceInput(fixture);
            await asActor(login, async tx => {
              await insertEvidence(tx, witness);
              await tx`update claim_transition_evidence set evidence_status = 'revoked' where id = ${witness.id}`;
            });
            try {
              const audits =
                await admin`select tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata
              from audit_log where metadata ->> 'evidenceId' = ${witness.id} order by action`;
              assert.deepEqual(
                audits.map(row => ({ ...row })),
                [
                  {
                    tenant_id: homeTenant,
                    actor_id: homeActor,
                    actor_role: 'staff',
                    action: 'claim.vehicle_transition_evidence_recorded',
                    entity_type: 'claim',
                    entity_id: fixture.claim.id,
                    metadata: { evidenceId: witness.id, kind: 'vehicle_valuation_delta' },
                  },
                  {
                    tenant_id: homeTenant,
                    actor_id: homeActor,
                    actor_role: 'staff',
                    action: 'claim.vehicle_transition_evidence_revoked',
                    entity_type: 'claim',
                    entity_id: fixture.claim.id,
                    metadata: { evidenceId: witness.id },
                  },
                ]
              );
            } finally {
              await admin`delete from claim_transition_evidence where id = ${witness.id}`;
            }
          }
        );
        await t.test('a refused runtime evidence write leaves no audit row', async () => {
          const input = evidenceInput(fixture, { evidence_status: 'signed' });
          await assert.rejects(
            asActor(login, tx => insertEvidence(tx, input)),
            { code: '42501' }
          );
          assert.equal(
            (await admin`select id from audit_log where metadata ->> 'evidenceId' = ${input.id}`)
              .length,
            0
          );
        });
        await t.test(
          'a mixed-case, padded vehicle category is a vehicle case for the writer, as in intake',
          async () => {
            await rolledBack(login, async tx => {
              const witness = evidenceInput(fixture, {
                claim_id: fixture.paddedVehicleClaim.id,
                source_document_id: fixture.paddedDocument.id,
              });
              await insertEvidence(tx, witness);
              const [row] =
                await tx`select reference_id from claim_transition_evidence where id = ${witness.id}`;
              assert.match(row.reference_id, /^document-sha256:[0-9a-f]{64}$/u);
            });
          }
        );
        await t.test(
          'the assigned staff can record both exact pairs and revoke/re-record a witness',
          async () => {
            await rolledBack(login, async tx => {
              const witness = evidenceInput(fixture);
              await insertEvidence(tx, witness);
              // The database, not the caller, fixes the reviewed document version.
              const [recorded] = await tx`select e.reference_id as digest,
                'document-sha256:' || encode(sha256(convert_to(jsonb_build_array(d.id, d.tenant_id, d.claim_id, d.bucket,
                  d.file_path, d.file_type, d.file_size, d.name, d.category::text, d.classification,
                  d.uploaded_by, d.created_at)::text, 'UTF8')), 'hex') as expected
                from claim_transition_evidence e join claim_documents d on d.id = e.source_document_id
                where e.id = ${witness.id}`;
              assert.match(recorded.digest, /^document-sha256:[0-9a-f]{64}$/u);
              assert.equal(recorded.digest, recorded.expected);
              await insertEvidence(
                tx,
                evidenceInput(fixture, {
                  evidence_type: 'service_consent',
                  evidence_status: 'signed',
                })
              );
              assert.equal(
                (
                  await tx`select id from claim_transition_evidence where claim_id = ${fixture.claim.id} for update`
                ).length,
                2
              );
              await tx`update claim_transition_evidence set evidence_status = 'revoked' where id = ${witness.id}`;
              const active =
                await tx`select evidence_type from claim_transition_evidence where claim_id = ${fixture.claim.id} and evidence_status <> 'revoked'`;
              assert.deepEqual(
                active.map(row => row.evidence_type),
                ['service_consent']
              );
              await insertEvidence(tx, evidenceInput(fixture));
              assert.equal(
                (
                  await tx`select id from claim_transition_evidence where claim_id = ${fixture.claim.id}`
                ).length,
                3
              );
            });
          }
        );
        for (const [name, overrides] of Object.entries({
          medical_kind: { evidence_type: 'medical_consent', evidence_status: 'signed' },
          human_review: { evidence_type: 'human_review' },
          mismatched_status: { evidence_status: 'signed' },
          initially_revoked: { evidence_status: 'revoked' },
          null_document: { source_document_id: null },
          missing_document: { source_document_id: 'does-not-exist' },
          other_case_document: { source_document_id: fixture.otherDocument.id },
          foreign_document: { source_document_id: fixture.foreignDocument.id },
          empty_document: { source_document_id: fixture.emptyDocument.id },
          incomplete_document: { source_document_id: fixture.incompleteDocument.id },
          noncanonical_document: { source_document_id: fixture.noncanonicalDocument.id },
          non_vehicle_case: { claim_id: fixture.nonVehicleClaim.id },
          false_recorder: { recorded_by_id: otherStaff },
          foreign_tenant: { tenant_id: foreignTenant },
          access_override: { access_tenant_id: foreignTenant },
          reference_override: { reference_id: 'untrusted' },
          timestamp_override: { recorded_at: '2020-01-01T00:00:00Z' },
        })) {
          await t.test(`INSERT refuses ${name} and persists nothing`, async () => {
            const input = evidenceInput(fixture, overrides);
            await assert.rejects(
              asActor(login, tx => insertEvidence(tx, input)),
              { code: '42501' }
            );
            assert.equal(
              (await admin`select id from claim_transition_evidence where id = ${input.id}`).length,
              0
            );
          });
        }
        for (const actor of [
          { id: otherStaff, role: 'staff' },
          { id: homeActor, role: 'admin' },
          { id: foreignActor, role: 'staff' },
          { id: lead, role: 'admin' },
          { id: branchManager, role: 'branch_manager' },
          { id: 'missing-user', role: 'staff' },
        ]) {
          await t.test(`INSERT refuses principal ${actor.id}/${actor.role}`, async () => {
            await assert.rejects(
              asActor(
                login,
                tx =>
                  insertEvidence(
                    tx,
                    evidenceInput(fixture, {
                      recorded_by_id: actor.id,
                    })
                  ),
                actor
              ),
              { code: '42501' }
            );
          });
        }
        for (const tenant of [null, foreignTenant]) {
          await t.test(`absent/foreign tenant refuses INSERT (${tenant})`, async () => {
            await assert.rejects(
              asActor(login, tx => insertEvidence(tx, evidenceInput(fixture)), undefined, tenant),
              { code: '42501' }
            );
          });
        }
        await t.test('missing actor and mismatched access context refuse INSERT', async () => {
          await assert.rejects(
            login.begin(tx => insertEvidence(tx, evidenceInput(fixture))),
            { code: '42501' }
          );
          await assert.rejects(
            asActor(
              login,
              tx => insertEvidence(tx, evidenceInput(fixture)),
              undefined,
              homeTenant,
              foreignTenant
            ),
            { code: '42501' }
          );
        });
        await t.test(
          'every existing id update denial survives, including zero-row UPDATE',
          async () => {
            await rolledBack(login, async tx => {
              const input = evidenceInput(fixture);
              await insertEvidence(tx, input);
              for (const applies of [true, false]) {
                await assert.rejects(
                  tx.savepoint(
                    sp =>
                      sp`update claim_transition_evidence set id = id where id = ${input.id} and ${applies}`
                  ),
                  { code: '23514' }
                );
              }
            });
          }
        );
      }
    );
  });
});
