import assert from 'node:assert/strict';
import test from 'node:test';
import { homeActor, homeTenant } from './claim-correspondence.fixture';
import { scratchServerMissing } from './pg/scratch-database';
import { credential, runtime, withMigrationOwner } from './runtime-grants-fixture';
import {
  runVehicleCommandChild,
  scopedAssignee,
  type PhaseReceipt,
  seedVehicleCommandCases,
} from './vehicle-transition-evidence-command.fixture';

test(
  'real restricted vehicle command admits negotiation, respects revocation and rolls audit failures back',
  { timeout: 90_000 },
  async t => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return t.skip(missing);
    await withMigrationOwner('late', async (_owner, admin, url, password) => {
      const cases = await seedVehicleCommandCases(admin);
      const receipt = await runVehicleCommandChild(credential(url, runtime, password), cases);
      assert.equal(receipt.role, runtime);
      assert.deepEqual(receipt.passed, [
        'missing_pair',
        'partial_pair',
        'pair_allows_negotiation',
        'replay',
        'revoked_refuses',
        'record_audit_rollback',
        'revoke_audit_rollback',
        'same_branch_non_assignee_refused',
        'foreign_tenant_refused',
        'noncanonical_document_refused',
      ]);
      await t.test(
        'a document changed after review invalidates the old pair until a new review is attested',
        async () => {
          const recorded = await runVehicleCommandChild<PhaseReceipt>(
            credential(url, runtime, password),
            cases,
            'record'
          );
          assert.equal(recorded.evidence.length, 2);
          const digests = await admin`select id, reference_id as digest
            from claim_transition_evidence where claim_id = ${cases.changed.claimId}`;
          assert.equal(digests.length, 2);
          assert.ok(digests.every(row => /^document-sha256:[0-9a-f]{64}$/u.test(row.digest)));
          // Change the reviewed version through the migration owner (the runtime role cannot).
          await admin`update claim_documents set file_size = file_size + 1 where id = ${cases.changed.documentId}`;
          const verified = await runVehicleCommandChild<PhaseReceipt>(
            credential(url, runtime, password),
            cases,
            'verify'
          );
          const rows = await admin`select id, evidence_status, reference_id as digest
            from claim_transition_evidence where claim_id = ${cases.changed.claimId}
            order by recorded_at, id`;
          assert.deepEqual(rows.map(row => row.evidence_status).sort(), [
            'reviewed',
            'revoked',
            'revoked',
            'signed',
          ]);
          const active = rows.filter(row => row.evidence_status !== 'revoked');
          assert.deepEqual(active.map(row => row.id).sort(), [...verified.evidence].sort());
          assert.ok(active.every(row => !digests.some(old => old.digest === row.digest)));
          const audits =
            await admin`select action from audit_log where entity_id = ${cases.changed.claimId}`;
          assert.equal(audits.filter(row => row.action.endsWith('_recorded')).length, 4);
          assert.equal(audits.filter(row => row.action.endsWith('_revoked')).length, 2);
          const [claim] =
            await admin`select case_lifecycle_state as state from claim where id = ${cases.changed.claimId}`;
          assert.equal(claim.state, 'recovery');
        }
      );
      await t.test(
        'pair allows one lifecycle transition with exact evidence and audit records',
        async () => {
          const [{ state, recovery, version }] =
            await admin`select case_lifecycle_state as state, recovery_lifecycle_state as recovery, lifecycle_version as version from claim where id = ${cases.accepted.claimId}`;
          assert.deepEqual(
            { state, recovery, version },
            { state: 'recovery', recovery: 'negotiation', version: 1 }
          );
          const history =
            await admin`select from_status, to_status from claim_stage_history where claim_id = ${cases.accepted.claimId}`;
          assert.deepEqual(
            history.map(row => ({ ...row })),
            [{ from_status: 'evaluation', to_status: 'negotiation' }]
          );
          const events =
            await admin`select event_name, payload from domain_events where entity_id = ${cases.accepted.claimId} order by event_name`;
          assert.deepEqual(
            events.map(row => row.event_name),
            ['case.lifecycle_changed', 'claim.status_changed', 'recovery.lifecycle_changed']
          );
          for (const event of events) {
            assert.equal(event.payload.evidenceCount, 2);
            assert.deepEqual(
              [...event.payload.evidenceIds].sort(),
              [...receipt.evidence.accepted].sort()
            );
          }
          const audits =
            await admin`select tenant_id, actor_id, actor_role, action, metadata from audit_log where entity_id = ${cases.accepted.claimId}`;
          assert.equal(audits.length, 2, 'replaying consent does not duplicate its audit');
          for (const row of audits) {
            assert.equal(row.tenant_id, homeTenant);
            assert.equal(row.actor_id, homeActor);
            assert.equal(row.actor_role, 'staff');
            assert.equal(row.action, 'claim.vehicle_transition_evidence_recorded');
          }
          assert.deepEqual(
            audits.map(row => row.metadata.evidenceId).sort(),
            [...receipt.evidence.accepted].sort()
          );
        }
      );
      await t.test(
        'revoked proof refuses without changing the independent case lifecycle',
        async () => {
          const [{ state, version }] =
            await admin`select case_lifecycle_state as state, lifecycle_version as version from claim where id = ${cases.revoked.claimId}`;
          assert.deepEqual({ state, version }, { state: 'evaluation', version: 0 });
          const [row] =
            await admin`select evidence_status from claim_transition_evidence where id = ${receipt.evidence.revoked[1]}`;
          assert.equal(row.evidence_status, 'revoked');
          const audits =
            await admin`select action from audit_log where entity_id = ${cases.revoked.claimId}`;
          assert.equal(
            audits.filter(row => row.action === 'claim.vehicle_transition_evidence_revoked').length,
            1
          );
          assert.equal(
            (
              await admin`select id from claim_stage_history where claim_id = ${cases.revoked.claimId}`
            ).length,
            0
          );
        }
      );
      await t.test(
        'failed real audit INSERT removes the new evidence row in the same transaction',
        async () => {
          assert.equal(
            (
              await admin`select id from claim_transition_evidence where claim_id = ${cases.auditRecord.claimId}`
            ).length,
            0
          );
          assert.equal(
            (await admin`select id from audit_log where entity_id = ${cases.auditRecord.claimId}`)
              .length,
            0
          );
        }
      );
      await t.test('failed revocation audit restores the prior active witness', async () => {
        const evidence =
          await admin`select id, evidence_status from claim_transition_evidence where claim_id = ${cases.auditRevoke.claimId}`;
        assert.equal(evidence.length, 2);
        assert.deepEqual(evidence.map(row => row.evidence_status).sort(), ['reviewed', 'signed']);
        const audits =
          await admin`select action from audit_log where entity_id = ${cases.auditRevoke.claimId}`;
        assert.equal(audits.length, 2);
        assert.ok(audits.every(row => row.action === 'claim.vehicle_transition_evidence_recorded'));
      });
      await t.test(
        'an active same-case document with noncanonical provenance never creates evidence or audit',
        async () => {
          const [document] = await admin`select tenant_id, claim_id, file_size, created_at,
          public.claim_document_provenance_ok(tenant_id, claim_id, id) as valid
          from claim_documents where id = ${cases.noncanonical.documentId}`;
          assert.equal(document.tenant_id, homeTenant);
          assert.equal(document.claim_id, cases.noncanonical.claimId);
          assert.ok(document.file_size > 0 && document.created_at);
          assert.equal(document.valid, false);
          assert.equal(
            (
              await admin`select id from claim_transition_evidence where claim_id = ${cases.noncanonical.claimId}`
            ).length,
            0
          );
          assert.equal(
            (await admin`select id from audit_log where entity_id = ${cases.noncanonical.claimId}`)
              .length,
            0
          );
          assert.equal(
            (
              await admin`select id from claim_stage_history where claim_id = ${cases.noncanonical.claimId}`
            ).length,
            0
          );
        }
      );
      await t.test(
        'other staff and other tenants cannot read, record or invalidate assigned evidence',
        async () => {
          const evidence =
            await admin`select id, evidence_status from claim_transition_evidence where claim_id = ${cases.scoped.claimId}`;
          assert.deepEqual(
            evidence.map(row => ({ ...row })),
            [{ id: receipt.evidence.scoped, evidence_status: 'reviewed' }]
          );
          const audits =
            await admin`select actor_id, action from audit_log where entity_id = ${cases.scoped.claimId}`;
          assert.deepEqual(
            audits.map(row => ({ ...row })),
            [{ actor_id: scopedAssignee, action: 'claim.vehicle_transition_evidence_recorded' }]
          );
        }
      );
    });
  }
);
