import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import { regrantWriter } from './claim-authority-regrant-writer.fixture';
import { withDomainPools } from './claim-correspondence-domain.fixture';
import {
  earlier,
  grantInput,
  insertGrant,
  past,
  revoke,
  withRegisterDb,
} from './claim-correspondence.fixture';

test('explicit re-grant of a case authority through the real writer on the restricted runtime role', async t => {
  await withRegisterDb(
    t,
    async ({ admin, runtime }) => {
      await withDomainPools(admin, runtime, async () => {
        const { grant, revokeById, seed, rows, audits } = await regrantWriter(admin);

        await t.test('an active authority keeps answering conflict', async () => {
          const { claim, doc } = await seed();
          assert.equal((await grant(claim.id, doc.id)).ok, true);
          assert.deepEqual(await grant(claim.id, doc.id), { ok: false, code: 'conflict' });
          assert.equal((await rows(claim.id)).length, 1);
          assert.equal((await audits(claim.id)).length, 1, 'only the first grant is audited');
        });

        await t.test('an expired but unrevoked authority still blocks a new grant', async () => {
          const { claim, doc } = await seed();
          await insertGrant(admin, {
            ...grantInput(claim, doc),
            granted_at: earlier,
            expires_at: past,
          });
          assert.deepEqual(await grant(claim.id, doc.id), { ok: false, code: 'conflict' });
          const [only] = await rows(claim.id);
          assert.equal(only.revoked_at, null);
          assert.equal((await rows(claim.id)).length, 1);
        });

        await t.test(
          'after an explicit revocation a new row and its audit row commit together',
          async () => {
            const { claim, doc } = await seed();
            const first = await grant(claim.id, doc.id);
            assert.ok(first.ok);
            assert.equal((await revokeById(claim.id, first.authorityId)).ok, true);
            const correlationId = randomUUID();
            const second = await grant(claim.id, doc.id, { correlationId, version: 'v2' });
            assert.ok(second.ok);
            assert.notEqual(second.authorityId, first.authorityId);
            const stored = await rows(claim.id);
            assert.equal(stored.length, 2);
            assert.ok(stored.find(row => row.id === first.authorityId)?.revoked_at);
            assert.equal(stored.find(row => row.id === second.authorityId)?.revoked_at, null);
            const logged = await audits(claim.id);
            assert.deepEqual(
              logged.map(row => [row.entity_id, row.metadata]),
              [
                [first.authorityId, { claimId: claim.id, kind: 'recovery_agreement' }],
                [second.authorityId, { claimId: claim.id, kind: 'recovery_agreement' }],
              ]
            );
            // The same correlation id replays the same row without a second row or audit row.
            const replay = await grant(claim.id, doc.id, { correlationId, version: 'v2' });
            assert.deepEqual(replay, { ok: true, authorityId: second.authorityId });
            assert.equal((await rows(claim.id)).length, 2);
            assert.equal((await audits(claim.id)).length, 2);
            // The new row is now the active one: a further grant is refused again.
            assert.deepEqual(await grant(claim.id, doc.id), { ok: false, code: 'conflict' });
          }
        );

        await t.test('a failing audit insert rolls the whole re-grant back', async () => {
          const { claim, doc } = await seed();
          const first = await grant(claim.id, doc.id);
          assert.ok(first.ok);
          await revokeById(claim.id, first.authorityId);
          // Scratch-only fault: the audit INSERT of this case is rejected after the grant row exists.
          const fault = `regrant_audit_fault_${randomUUID().replaceAll('-', '')}`;
          await admin.unsafe(`alter table public.audit_log add constraint ${fault}
            check (not (metadata->>'claimId' = '${claim.id}'
              and action = 'claim_authority.granted')) not valid`);
          await assert.rejects(grant(claim.id, doc.id), (error: unknown) => {
            const driver = error instanceof Error && error.cause ? error.cause : error;
            assert.equal((driver as { code?: string }).code, '23514');
            return true;
          });
          const stored = await rows(claim.id);
          assert.equal(stored.length, 1, 'no replacement row survives the audit failure');
          assert.ok(stored[0].revoked_at, 'the predecessor stays revoked and is never reactivated');
          assert.equal((await audits(claim.id)).length, 1, 'only the first grant stays audited');
        });

        await t.test('a revoked row of another kind does not free the requested kind', async () => {
          const { claim, doc } = await seed();
          const recovery = await grant(claim.id, doc.id);
          assert.ok(recovery.ok);
          const assignment = await insertGrant(admin, grantInput(claim, doc, 'signed_assignment'));
          await revoke(admin, assignment);
          assert.deepEqual(await grant(claim.id, doc.id), { ok: false, code: 'conflict' });
        });
      });
    },
    1,
    true
  );
});
