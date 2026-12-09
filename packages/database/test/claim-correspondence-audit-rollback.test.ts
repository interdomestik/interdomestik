import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import {
  createBases,
  documentInput,
  homeActor,
  insertClaim,
  insertDocument,
  insertEntry,
  outboundInput,
  past,
  restricted,
} from './claim-correspondence.fixture';
import { actor, ownBranch } from './claim-correspondence-domain.fixture';
import { auditInsertRefused } from './claim-information-request-audit.proof';
import { withWriterRegister } from './claim-correspondence-writers.fixture';

// The register commands write their audit row in the command's own transaction. When the runtime
// role is refused that insert, the change and its dependent rows must roll back with it.
test('a refused audit insert rolls back the register change on the restricted runtime connection', async t => {
  await withWriterRegister(t, async ({ admin, runtime, role }, domain) => {
    const staff = actor(homeActor, 'staff');
    const claim = await insertClaim(admin, { branch: ownBranch });
    const { document, bases, entry } = await restricted(runtime, async tx => {
      const document = await insertDocument(tx, documentInput(claim));
      const bases = await createBases(tx, claim, document);
      const entry = outboundInput(claim, bases);
      await insertEntry(tx, entry);
      return { document, bases, entry };
    });
    const refuseAudit = async <T>(run: () => Promise<T>) => {
      await admin.unsafe(`revoke insert on audit_log from "${role}"`);
      try {
        await assert.rejects(run(), auditInsertRefused);
      } finally {
        await admin.unsafe(`grant insert on audit_log to "${role}"`);
      }
    };
    const audited = async (entityId: string) =>
      (await admin`select 1 from audit_log where entity_id = ${entityId}`).length;

    await t.test('follow-up change', async () => {
      const [before] =
        await admin`select follow_up_at from claim_correspondence where id = ${entry.id}`;
      const expected = before.follow_up_at ? new Date(before.follow_up_at).toISOString() : null;
      await refuseAudit(() =>
        domain.setCorrespondenceFollowUp(staff.session, staff.authority, {
          claimId: claim.id,
          correspondenceId: entry.id,
          expectedFollowUpAt: expected,
          followUpAt: '2031-01-01T00:00:00.000Z',
        })
      );
      const [after] =
        await admin`select follow_up_at from claim_correspondence where id = ${entry.id}`;
      assert.deepEqual(after.follow_up_at, before.follow_up_at);
      assert.equal(await audited(entry.id), 0);
    });

    await t.test(
      'follow-up audit follows the stored microsecond value, not JavaScript dates',
      async () => {
        const followUp = (expectedFollowUpAt: string | null, followUpAt: string) =>
          domain.setCorrespondenceFollowUp(staff.session, staff.authority, {
            claimId: claim.id,
            correspondenceId: entry.id,
            expectedFollowUpAt,
            followUpAt,
          });
        const count = async () =>
          (
            await admin`select 1 from audit_log
            where action = 'claim_correspondence.follow_up_set' and entity_id = ${entry.id}`
          ).length;
        const store = (value: string) =>
          admin`update claim_correspondence set follow_up_at = ${value}::timestamptz
          where id = ${entry.id}`;
        const base = await count();
        const cases: [string, string, string, string, number][] = [
          // stored, expectation, new value, label, audit rows added
          [
            '2031-01-01 00:00:00.001+00',
            '2031-01-01T00:00:00.001Z',
            '2031-01-01T00:00:00.001Z',
            'same ms',
            0,
          ],
          [
            '2031-01-01 00:00:00.001+00',
            '2031-01-01T00:00:00.0009999Z',
            '2031-01-01T00:00:00.001Z',
            'rounds to stored',
            0,
          ],
          [
            '2031-01-01 00:00:00.001+00',
            '2031-01-01T00:00:00.0009999Z',
            '2031-01-01T00:00:00.000Z',
            'real change by 1 ms',
            1,
          ],
          [
            '2031-01-01 00:00:00.001+00',
            '2031-01-01T00:00:00.0010004Z',
            '2031-01-01T00:00:00.001Z',
            'rounds to stored (above)',
            0,
          ],
        ];
        let expected = base;
        for (const [stored, before, after, label, added] of cases) {
          await store(stored);
          assert.equal((await followUp(before, after)).ok, true, label);
          expected += added;
          assert.equal(await count(), expected, label);
        }
        const nullEntry = await restricted(runtime, async tx => {
          const row = outboundInput(claim, bases);
          await insertEntry(tx, row);
          return row;
        });
        await admin`update claim_correspondence set follow_up_at = null where id = ${nullEntry.id}`;
        const result = await domain.setCorrespondenceFollowUp(staff.session, staff.authority, {
          claimId: claim.id,
          correspondenceId: nullEntry.id,
          expectedFollowUpAt: null,
          followUpAt: null,
        });
        assert.equal(result.ok, true);
        assert.equal(await audited(nullEntry.id), 0, 'null to null');
      }
    );

    await t.test('authority revocation', async () => {
      const authorityId = bases.recovery.id;
      await refuseAudit(() =>
        domain.revokeCaseAuthority(staff.session, staff.authority, {
          claimId: claim.id,
          authorityId,
        })
      );
      const [row] = await admin`select revoked_at from claim_authorities where id = ${authorityId}`;
      assert.equal(row.revoked_at, null);
      assert.equal(await audited(authorityId), 0);
    });

    await t.test('outbound entry with its document links', async () => {
      const input = {
        claimId: claim.id,
        correlationId: randomUUID(),
        partyKind: 'insurer',
        partyOrganisation: 'Example insurer',
        channel: 'email',
        occurredAt: past,
        body: 'Evidence sent',
        recoveryAuthorityId: bases.recovery.id,
        representationAuthorityId: bases.representation.id,
        sharingAuthorityId: bases.sharing.id,
        sharingCoveredByConsentConfirmed: true,
        sharedDocumentIds: [document.id],
      };
      const stored = () =>
        admin`select id from claim_correspondence where correlation_id = ${input.correlationId}`;
      await refuseAudit(() =>
        domain.recordOutboundCorrespondence(staff.session, staff.authority, input)
      );
      assert.equal((await stored()).length, 0, 'no entry survives the refused audit row');
      assert.equal(
        (await admin`select 1 from claim_correspondence_documents where claim_id = ${claim.id}`)
          .length,
        0,
        'no document link survives either'
      );
      // Control: with the grant back, the same command succeeds and audits exactly once.
      const result = await domain.recordOutboundCorrespondence(
        staff.session,
        staff.authority,
        input
      );
      assert.equal(result.ok, true, JSON.stringify(result));
      const [created] = await stored();
      assert.equal(await audited(created.id), 1);
    });
  });
});
