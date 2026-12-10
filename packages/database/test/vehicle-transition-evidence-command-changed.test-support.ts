import assert from 'node:assert/strict';
import type { TenantAuthority } from '../src/tenant-authority';
import type {
  ChangedPhase,
  CommandCase,
  CommandCases,
} from './vehicle-transition-evidence-command.fixture';
import {
  advanced,
  kinds,
  openHarness,
  recordPair,
  refused,
  rejected,
} from './vehicle-transition-evidence-command-harness.test-support';
import { runSequentially } from './in-order';

// Owner rule 2026-12-09: a document changed after review needs a new review, and restoring the
// recorded value revives nothing. The parent changes (`changed`) or changes and restores
// (`restored`) the reviewed document through the migration owner between the two phases.
export async function proveChangedDocument(phase: ChangedPhase) {
  const cases = JSON.parse(process.env.OFFICE_VEHICLE_COMMAND_PROOF!) as CommandCases;
  const changed = await openHarness(cases.changed);
  const restored = await openHarness(cases.restored);
  if (phase === 'record') {
    const ids = [...(await recordPair(changed)), ...(await recordPair(restored))];
    await runSequentially([changed, restored], async harness => {
      assert.deepEqual(
        (await harness.read()).map(row => row.stale),
        [false, false]
      );
    });
    return {
      phase,
      evidence: ids,
      shown: { changed: await changed.shown(), restored: await restored.shown() },
    };
  }
  const fresh: string[] = [];
  await runSequentially(
    [
      ['changed', changed, false],
      ['restored', restored, true],
    ] as const,
    async ([name, harness, restoredValue]) => {
      // The database revoked both proofs when the covered fact changed: nothing is active, so the
      // reader and the transition see no proof and the staff screen has nothing left to invalidate.
      assert.deepEqual(await harness.read(), [], `${name}: persisted invalidation`);
      assert.deepEqual(await harness.advance(), rejected, `${name}: no negotiation on old proof`);
      const [oldReference] = await harness.recordedReferences();
      assert.match(String(oldReference), /^document-sha256:[0-9a-f]{64}$/u);
      const currentVersion = await harness.versionOf();
      // Restoring the value reproduces the reviewed digest, so only the persisted revocation
      // keeps the old proof from counting again.
      assert.equal(currentVersion === oldReference, restoredValue, `${name}: digest relation`);
      await runSequentially(kinds, async kind => {
        if (!restoredValue) {
          assert.deepEqual(
            await harness.record(kind, oldReference ?? undefined),
            refused,
            `${name}/${kind}: an attestation of the version no longer current is refused`
          );
        }
      });
      assert.deepEqual(await harness.advance(), rejected);
      await runSequentially(kinds, async kind => {
        const outcome = await harness.record(kind);
        assert.ok(
          outcome.success,
          `${name}/${kind}: a new review is accepted: ${JSON.stringify(outcome)}`
        );
        fresh.push(outcome.data.evidenceId);
      });
      assert.deepEqual(
        (await harness.read()).map(row => row.stale),
        [false, false]
      );
      assert.deepEqual(await harness.advance(), advanced);
    }
  );
  return {
    phase,
    evidence: fresh,
    shown: { changed: await changed.shown(), restored: await restored.shown() },
  };
}

export async function proveScopeRefusals(
  command: typeof import('../../domain-claims/src/staff-claims/vehicle-transition-evidence'),
  fixture: CommandCase,
  authorities: Record<'assignee' | 'nonAssignee' | 'foreign', TenantAuthority>
) {
  const { claimId, documentId } = fixture;
  const candidates = await command.readAssignedVehicleCandidateDocuments({
    authority: authorities.assignee,
    claimId,
  });
  // The other principals present the real, current version: only their scope can refuse them.
  const documentVersion = candidates.find(candidate => candidate.id === documentId)!.version;
  assert.match(documentVersion, /^document-sha256:[0-9a-f]{64}$/u);
  const record = (
    authority: TenantAuthority,
    kind: 'vehicle_valuation_delta' | 'service_consent'
  ) =>
    command.writeVehicleTransitionEvidence(authority, {
      action: 'record',
      claimId,
      documentId,
      documentVersion,
      kind,
      attested: true,
    });
  const seed = await record(authorities.assignee, 'vehicle_valuation_delta');
  assert.ok(seed.success, JSON.stringify(seed));
  const evidenceId = seed.data.evidenceId;
  assert.deepEqual(
    await command.readAssignedVehicleTransitionEvidence({
      authority: authorities.assignee,
      claimId,
    }),
    [{ id: evidenceId, kind: 'vehicle_valuation_delta', documentId, stale: false }]
  );
  await runSequentially([authorities.nonAssignee, authorities.foreign], async authority => {
    assert.deepEqual(
      await command.readAssignedVehicleCandidateDocuments({ authority, claimId }),
      [],
      'the shown version is read only inside the assignee scope'
    );
  });
  const denied = { success: false, error: 'VEHICLE_EVIDENCE_REFUSED' };
  await runSequentially([authorities.nonAssignee, authorities.foreign], async authority => {
    assert.deepEqual(await record(authority, 'service_consent'), denied);
    assert.deepEqual(
      await command.writeVehicleTransitionEvidence(authority, {
        action: 'invalidate',
        claimId,
        evidenceId,
      }),
      denied
    );
    assert.deepEqual(
      await command.readAssignedVehicleTransitionEvidence({ authority, claimId }),
      []
    );
  });
  return evidenceId;
}
