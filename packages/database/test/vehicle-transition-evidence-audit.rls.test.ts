import assert from 'node:assert/strict';
import test from 'node:test';
import { withDisposableClient } from '../src/disposable-client';
import { homeActor, homeTenant } from './claim-correspondence.fixture';
import { scratchServerMissing } from './pg/scratch-database';
import { credential, runtime, withMigrationOwner } from './runtime-grants-fixture';
import {
  asActor,
  evidenceInput,
  insertEvidence,
  rolledBack,
  seedVehicleEvidence,
} from './vehicle-transition-evidence.fixture';

test('production runtime vehicle evidence writes carry their own audit row and category rule', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withMigrationOwner('late', async (_owner, admin, url, password) => {
    const fixture = await seedVehicleEvidence(admin);
    await withDisposableClient(
      credential(url, runtime, password),
      { applicationName: 'vehicle_transition_evidence_audit_proof', max: 2 },
      async login => {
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
        await t.test('a skipped insert (ON CONFLICT DO NOTHING) leaves no audit row', async () => {
          const first = evidenceInput(fixture);
          const second = evidenceInput(fixture);
          try {
            await asActor(login, async tx => {
              await insertEvidence(tx, first);
              const skipped = await tx`insert into claim_transition_evidence ${tx(second)}
                on conflict do nothing returning id`;
              assert.equal(
                skipped.length,
                0,
                'the active witness already exists: the insert is skipped'
              );
            });
            assert.equal(
              (await admin`select id from audit_log where metadata ->> 'evidenceId' = ${first.id}`)
                .length,
              1
            );
            assert.equal(
              (await admin`select id from audit_log where metadata ->> 'evidenceId' = ${second.id}`)
                .length,
              0,
              'no audit row for an evidence id that was never inserted'
            );
          } finally {
            await admin`delete from claim_transition_evidence where id = ${first.id}`;
          }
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
      }
    );
  });
});
