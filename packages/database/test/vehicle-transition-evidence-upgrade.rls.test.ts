import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readReleaseJournal } from '../src/release-journal-ledger';
import { homeActor } from './claim-correspondence.fixture';
import { scratchServerMissing } from './pg/scratch-database';
import { credential, runtime, withMigrationOwner } from './runtime-grants-fixture';
import {
  runVehicleCommandChild,
  seedLegacyVehicleCases,
} from './vehicle-transition-evidence-command.fixture';
import type { LegacyCases } from './vehicle-transition-evidence-command-legacy.test-support';

test(
  'a populated 0121 database upgraded to 0122 admits no vehicle negotiation on legacy proof rows',
  { timeout: 90_000 },
  async t => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return t.skip(missing);
    let legacy: LegacyCases | undefined;
    let before: readonly Record<string, unknown>[] = [];
    await withMigrationOwner(
      'populated',
      async (_owner, admin, url, password) => {
        assert.ok(legacy);
        const snapshot = () => admin`select id, claim_id, evidence_type, evidence_status,
          source_document_id, reference_id from claim_transition_evidence order by id`;
        await t.test('the upgrade rewrites no legacy evidence row', async () => {
          assert.equal(before.length, 4);
          assert.deepEqual(
            (await snapshot()).map(row => ({ ...row })),
            before
          );
          assert.ok(before.every(row => row.reference_id === null));
          assert.deepEqual(
            before.filter(row => row.source_document_id === null).length,
            2,
            'one pair names no document at all'
          );
          const [{ count }] =
            await admin`select count(*)::int as count from drizzle.__drizzle_migrations`;
          const journal = readReleaseJournal(fileURLToPath(new URL('../drizzle', import.meta.url)));
          assert.equal(count, journal.length);
        });
        const receipt = await runVehicleCommandChild<{
          receipt: Record<string, { revoked: string[]; fresh: string[] }>;
        }>(credential(url, runtime, password), legacy, 'legacy');
        await t.test('staff revoke the unverifiable rows and attest a new review', async () => {
          for (const [name, claim] of [
            ['documentless', legacy!.documentless.claimId],
            ['mismatched', legacy!.mismatched.claimId],
          ] as const) {
            const { revoked, fresh } = receipt.receipt[name];
            const rows =
              await admin`select id, evidence_status, reference_id from claim_transition_evidence
              where claim_id = ${claim} order by recorded_at, id`;
            assert.deepEqual(
              rows
                .filter(row => row.evidence_status === 'revoked')
                .map(row => row.id)
                .sort(),
              [...revoked].sort()
            );
            const active = rows.filter(row => row.evidence_status !== 'revoked');
            assert.deepEqual(active.map(row => row.id).sort(), [...fresh].sort());
            assert.ok(
              active.every(row => /^document-sha256:[0-9a-f]{64}$/u.test(String(row.reference_id)))
            );
            const audits = await admin`select actor_id, actor_role, action from audit_log
              where entity_id = ${claim} order by action, id`;
            assert.deepEqual(
              audits.map(row => ({ ...row })),
              [
                ...revoked.map(() => ({
                  actor_id: homeActor,
                  actor_role: 'staff',
                  action: 'claim.vehicle_transition_evidence_revoked',
                })),
                ...fresh.map(() => ({
                  actor_id: homeActor,
                  actor_role: 'staff',
                  action: 'claim.vehicle_transition_evidence_recorded',
                })),
              ].sort((a, b) => a.action.localeCompare(b.action))
            );
            const [state] =
              await admin`select case_lifecycle_state as state from claim where id = ${claim}`;
            assert.equal(state.state, 'recovery');
          }
        });
      },
      async admin => {
        legacy = await seedLegacyVehicleCases(admin);
        before = (
          await admin`select id, claim_id, evidence_type, evidence_status, source_document_id,
            reference_id from claim_transition_evidence order by id`
        ).map(row => ({ ...row }));
      }
    );
  }
);
