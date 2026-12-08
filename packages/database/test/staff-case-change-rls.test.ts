import assert from 'node:assert/strict';
import test from 'node:test';

import { eq } from 'drizzle-orm';

import { claims } from '../src/schema';
import { KS_TENANT_ID, MK_TENANT_ID } from './s8-claim-restricted-rls.fixture';
import { whileClaimWriterHoldsLock, withStatusFixture } from './wp11-claim-status-rls.fixture';
import {
  caseWrites,
  loadCaseCommands,
  newBranchClaim,
  runCaseCommand,
  scopeRefusal,
  seedAcceptedAgreement,
  staffActor,
  withBranchOffice,
} from './staff-case-change-rls.test-support';

// Order #112.5: case-changing staff commands act only on the actor's own case, not the whole
// branch. Proven under the restricted runtime role on a real database (R-06).
const COMMANDS = ['status', 'recovery', 'agreement', 'success_fee'] as const;
type Command = (typeof COMMANDS)[number];
const claimStatusFor = (command: Command) => (command === 'status' ? 'submitted' : 'evaluation');

test('staff case-changing commands are scoped to the assignee', async suite => {
  await withStatusFixture(suite, async fixture => {
    await withBranchOffice(fixture, async office => {
      const commands = await loadCaseCommands();
      const assignee = staffActor(commands, fixture.staffId, KS_TENANT_ID, office.branchId);
      const peer = staffActor(commands, fixture.peerStaffId, KS_TENANT_ID, office.branchId);

      async function prepare(command: Command) {
        const claimId = await newBranchClaim(
          fixture,
          office,
          claimStatusFor(command),
          fixture.staffId
        );
        if (command === 'success_fee') await seedAcceptedAgreement(commands, assignee, claimId);
        return claimId;
      }

      for (const command of COMMANDS) {
        await suite.test(`${command}: the assignee changes their own case`, async () => {
          const claimId = await prepare(command);
          const before = await caseWrites(fixture, claimId);
          const result = await runCaseCommand(commands, command, assignee, claimId);
          assert.deepEqual(result, { ok: true, refusal: null });
          assert.notDeepEqual(await caseWrites(fixture, claimId), before);
        });

        await suite.test(
          `${command}: a same-branch colleague, another branch and another tenant are refused without a write`,
          async () => {
            const claimId = await prepare(command);
            const before = await caseWrites(fixture, claimId);
            const refused = [
              ['same-branch colleague', peer],
              [
                'other branch',
                staffActor(commands, fixture.staffId, KS_TENANT_ID, office.otherBranchId),
              ],
              ['other tenant', staffActor(commands, fixture.staffId, MK_TENANT_ID, null)],
            ] as const;
            for (const [label, actor] of refused) {
              const result = await runCaseCommand(commands, command, actor, claimId);
              assert.deepEqual(result, { ok: false, refusal: scopeRefusal(command) }, label);
            }
            assert.deepEqual(await caseWrites(fixture, claimId), before);
          }
        );
      }

      await suite.test(
        'status: branch staff take over an unassigned case and it becomes theirs',
        async () => {
          const claimId = await newBranchClaim(fixture, office, 'submitted', null);
          const result = await runCaseCommand(commands, 'status', peer, claimId);
          assert.deepEqual(result, { ok: true, refusal: null });
          const writes = await caseWrites(fixture, claimId);
          assert.equal(writes.claim?.staffId, fixture.peerStaffId);
          assert.ok(writes.audits.includes('claim.assigned'));
        }
      );

      await suite.test(
        'recovery, agreement and success fee refuse an unassigned case without a write',
        async () => {
          for (const command of ['recovery', 'agreement', 'success_fee'] as const) {
            const claimId = await prepare(command);
            await fixture.adminDb
              .update(claims)
              .set({ staffId: null })
              .where(eq(claims.id, claimId));
            const before = await caseWrites(fixture, claimId);
            const result = await runCaseCommand(commands, command, assignee, claimId);
            assert.deepEqual(
              result,
              { ok: false, refusal: 'Claim not found or access denied' },
              command
            );
            assert.deepEqual(await caseWrites(fixture, claimId), before, command);
          }
        }
      );

      await suite.test(
        'office lead: the tenant admin keeps public status changes on any case of the tenant',
        async () => {
          const claimId = await newBranchClaim(fixture, office, 'submitted', fixture.peerStaffId);
          const admin = commands.mintTestTenantAuthority(KS_TENANT_ID, {
            userId: fixture.adminId,
            role: 'tenant_admin',
          });
          const result = await commands.changeClaimStatus(
            admin,
            { claimId, toStatus: 'verification' },
            { hostId: null }
          );
          assert.ok(result.ok && result.changed);
          const writes = await caseWrites(fixture, claimId);
          assert.equal(writes.claim?.staffId, fixture.peerStaffId);
          assert.deepEqual(writes.history, [{ toStatus: 'verification' }]);
        }
      );

      for (const command of COMMANDS) {
        await suite.test(
          `${command}: a reassignment committed while the command waits is seen and refused`,
          async subtest => {
            const claimId = await prepare(command);
            const before = await caseWrites(fixture, claimId);
            let reassigned: unknown;
            const result = await whileClaimWriterHoldsLock(
              fixture,
              subtest.signal,
              async tx => {
                [reassigned] = await tx
                  .update(claims)
                  .set({ staffId: fixture.peerStaffId })
                  .where(eq(claims.id, claimId))
                  .returning();
              },
              () => runCaseCommand(commands, command, assignee, claimId)
            );
            // The scope refusal itself, not any failure (a transaction error would not do).
            assert.deepEqual(result, { ok: false, refusal: scopeRefusal(command) });
            assert.equal(
              (reassigned as { staffId?: string } | undefined)?.staffId,
              fixture.peerStaffId
            );
            // The claim row is exactly what the reassignment wrote (lifecycle states, version,
            // timestamps); agreements, history, audits, events, deliveries and requests as before.
            assert.deepEqual(await caseWrites(fixture, claimId), { ...before, claim: reassigned });
          }
        );
      }
    });
  });
});
