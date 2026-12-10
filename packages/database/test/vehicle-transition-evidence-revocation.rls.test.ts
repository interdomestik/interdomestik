import assert from 'node:assert/strict';
import test from 'node:test';
import { withDisposableClient } from '../src/disposable-client';
import { homeActor } from './claim-correspondence.fixture';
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
  tenantLead,
} from './vehicle-transition-evidence.fixture';

test('production runtime vehicle evidence revocation, legacy rows and duplicate races', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withMigrationOwner('late', async (owner, admin, url, password) => {
    const fixture = await seedVehicleEvidence(admin);
    await withDisposableClient(
      credential(url, runtime, password),
      {
        applicationName: 'vehicle_transition_evidence_revocation_proof',
        max: 2,
      },
      async login => {
        await t.test(
          'revocation cannot edit identity, witness, recorder or restore an active status',
          async () => {
            await rolledBack(login, async tx => {
              const input = evidenceInput(fixture);
              await insertEvidence(tx, input);
              for (const statement of [
                "set evidence_status = 'signed'",
                "set evidence_type = 'service_consent'",
                'set source_document_id = null',
                'set recorded_by_id = null',
                'set updated_at = now()',
              ])
                await assert.rejects(
                  tx.savepoint(sp =>
                    sp.unsafe(`update claim_transition_evidence ${statement} where id = $1`, [
                      input.id,
                    ])
                  ),
                  { code: '42501' }
                );
              await tx`update claim_transition_evidence set evidence_status = 'revoked' where id = ${input.id}`;
              await assert.rejects(
                tx.savepoint(
                  sp =>
                    sp`update claim_transition_evidence set evidence_status = 'reviewed' where id = ${input.id}`
                ),
                { code: '42501' }
              );
            });
          }
        );
        for (const actor of [
          { id: lead, role: 'admin' },
          { id: tenantLead, role: 'tenant_admin' },
          { id: otherStaff, role: 'staff' },
          { id: branchManager, role: 'branch_manager' },
        ]) {
          await t.test(`revocation decision for ${actor.role}`, async () => {
            await rolledBack(login, async tx => {
              const input = evidenceInput(fixture);
              await insertEvidence(tx, input);
              await tx`select set_config('app.current_actor_id', ${actor.id}, true), set_config('app.current_actor_role', ${actor.role}, true)`;
              const revoke = () =>
                tx.savepoint(
                  sp =>
                    sp`update claim_transition_evidence set evidence_status = 'revoked' where id = ${input.id} returning id`
                );
              if (actor.id === lead || actor.id === tenantLead)
                assert.equal((await revoke()).length, 1);
              else await assert.rejects(revoke(), { code: '42501' });
            });
          });
        }
        await t.test(
          'the relation is forced: its non-bypass owner sees no evidence without a tenant context',
          async () => {
            const input = evidenceInput(fixture);
            await insertEvidence(admin, input);
            try {
              const [flags] =
                await admin`select relrowsecurity as enabled, relforcerowsecurity as forced
                from pg_class where oid = 'public.claim_transition_evidence'::regclass`;
              assert.deepEqual({ ...flags }, { enabled: true, forced: true });
              const [role] =
                await owner`select rolbypassrls as bypass, rolsuper as super from pg_roles where rolname = current_user`;
              assert.deepEqual({ ...role }, { bypass: false, super: false });
              assert.equal(
                (await owner`select id from claim_transition_evidence where id = ${input.id}`)
                  .length,
                0
              );
              assert.equal(
                (await admin`select id from claim_transition_evidence where id = ${input.id}`)
                  .length,
                1
              );
            } finally {
              await admin`delete from claim_transition_evidence where id = ${input.id}`;
            }
          }
        );
        await t.test('unassigned cases deny staff revocation', async () => {
          const input = evidenceInput(fixture);
          await asActor(login, tx => insertEvidence(tx, input));
          try {
            await admin`update claim set "staffId" = null where id = ${fixture.claim.id}`;
            await assert.rejects(
              asActor(
                login,
                tx =>
                  tx`update claim_transition_evidence set evidence_status = 'revoked' where id = ${input.id}`
              ),
              { code: '42501' }
            );
          } finally {
            await admin`update claim set "staffId" = ${homeActor} where id = ${fixture.claim.id}`;
            await admin`delete from claim_transition_evidence where id = ${input.id}`;
          }
        });
        await t.test(
          'legacy non-vehicle evidence remains readable and lockable but never revocable by this writer',
          async () => {
            const input = evidenceInput(fixture, {
              evidence_type: 'human_review',
              source_document_id: null,
            });
            await insertEvidence(admin, input);
            try {
              await rolledBack(login, async tx => {
                assert.equal(
                  (
                    await tx`select id from claim_transition_evidence where id = ${input.id} for update`
                  ).length,
                  1
                );
                await assert.rejects(
                  tx.savepoint(
                    sp =>
                      sp`update claim_transition_evidence set evidence_status = 'revoked' where id = ${input.id}`
                  ),
                  { code: '42501' }
                );
              });
              const [kept] =
                await admin`select evidence_type, evidence_status from claim_transition_evidence where id = ${input.id}`;
              assert.deepEqual(
                { ...kept },
                { evidence_type: 'human_review', evidence_status: 'reviewed' }
              );
            } finally {
              await admin`delete from claim_transition_evidence where id = ${input.id}`;
            }
          }
        );
        await t.test(
          'concurrent duplicate witnesses admit one row, retaining unique active evidence',
          async () => {
            const inputs = [evidenceInput(fixture), evidenceInput(fixture)];
            const results = await Promise.allSettled(
              inputs.map(input => asActor(login, tx => insertEvidence(tx, input)))
            );
            assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
            const failed = results.find(result => result.status === 'rejected');
            assert.ok(failed?.status === 'rejected');
            assert.equal(failed.reason.code, '23505');
            assert.equal(
              (
                await admin`select id from claim_transition_evidence where id in ${admin(inputs.map(input => input.id))}`
              ).length,
              1
            );
          }
        );
      }
    );
  });
});
