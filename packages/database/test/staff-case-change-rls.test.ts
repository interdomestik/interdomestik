import assert from 'node:assert/strict';
import test from 'node:test';

import { eq } from 'drizzle-orm';

import { claims } from '../src/schema';
import { proveClosedAssignment } from './closed-assignment-rls.proof';
import { KS_TENANT_ID, MK_TENANT_ID } from './s8-claim-restricted-rls.fixture';
import { whileClaimWriterHoldsLock, withStatusFixture } from './wp11-claim-status-rls.fixture';
import {
  caseWrites,
  loadCaseCommands,
  newBranchClaim,
  runAssignment,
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

      // Order #112.5b: the assignment itself is scoped the same way (assignee, unassigned, office lead).
      await suite.test(
        'assignment: the assignee hands over or unassigns, and takeover of an unassigned case works',
        async () => {
          const owned = await newBranchClaim(fixture, office, 'submitted', fixture.staffId);
          const handover = await runAssignment(commands, assignee, owned, fixture.peerStaffId);
          assert.deepEqual(handover, { ok: true, refusal: null });
          const handed = await caseWrites(fixture, owned);
          assert.equal(handed.claim?.staffId, fixture.peerStaffId);
          assert.ok(handed.audits.includes('claim.assigned'));

          const mine = await newBranchClaim(fixture, office, 'submitted', fixture.staffId);
          assert.deepEqual(await runAssignment(commands, assignee, mine, null), {
            ok: true,
            refusal: null,
          });
          const cleared = await caseWrites(fixture, mine);
          assert.equal(cleared.claim?.staffId, null);
          assert.ok(cleared.audits.includes('claim.unassigned'));

          const free = await newBranchClaim(fixture, office, 'submitted', null);
          assert.deepEqual(await runAssignment(commands, peer, free, fixture.peerStaffId), {
            ok: true,
            refusal: null,
          });
          assert.equal((await caseWrites(fixture, free)).claim?.staffId, fixture.peerStaffId);
        }
      );

      await suite.test(
        'assignment: a colleague, another branch and another tenant are refused without a write',
        async () => {
          const claimId = await newBranchClaim(fixture, office, 'submitted', fixture.staffId);
          const before = await caseWrites(fixture, claimId);
          const refused = [
            ['same-branch colleague takes over', peer, fixture.peerStaffId],
            ['same-branch colleague hands to another', peer, fixture.staffId],
            ['same-branch colleague unassigns', peer, null],
            [
              'other branch',
              staffActor(commands, fixture.staffId, KS_TENANT_ID, office.otherBranchId),
              null,
            ],
            ['other tenant', staffActor(commands, fixture.staffId, MK_TENANT_ID, null), null],
          ] as const;
          for (const [label, actor, target] of refused) {
            const result = await runAssignment(commands, actor, claimId, target);
            assert.deepEqual(result, { ok: false, refusal: 'not_found' }, label);
          }
          assert.deepEqual(await caseWrites(fixture, claimId), before);
        }
      );

      await suite.test(
        'assignment: the office lead (tenant admin) reassigns a colleague case unchanged',
        async () => {
          const claimId = await newBranchClaim(fixture, office, 'submitted', fixture.peerStaffId);
          const admin = commands.mintTestTenantAuthority(KS_TENANT_ID, {
            userId: fixture.adminId,
            role: 'tenant_admin',
          });
          const result = await runAssignment(
            commands,
            { authority: admin },
            claimId,
            fixture.staffId
          );
          assert.deepEqual(result, { ok: true, refusal: null });
          const writes = await caseWrites(fixture, claimId);
          assert.equal(writes.claim?.staffId, fixture.staffId);
          assert.ok(writes.audits.includes('assign_owner'));
        }
      );

      await suite.test(
        'assignment: a reassignment committed while the handover waits is seen and refused',
        async subtest => {
          const claimId = await newBranchClaim(fixture, office, 'submitted', fixture.staffId);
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
            () => runAssignment(commands, assignee, claimId, null)
          );
          assert.deepEqual(result, { ok: false, refusal: 'not_found' });
          assert.deepEqual(await caseWrites(fixture, claimId), { ...before, claim: reassigned });
        }
      );

      await proveClosedAssignment(suite, fixture, commands, office);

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
