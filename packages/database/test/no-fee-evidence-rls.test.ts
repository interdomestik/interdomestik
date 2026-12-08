import assert from 'node:assert/strict';
import test from 'node:test';
import { eq, inArray, sql } from 'drizzle-orm';
import { branches, claims, user } from '../src/schema';
import { KS_TENANT_ID, MK_TENANT_ID } from './s8-claim-restricted-rls.fixture';
import { whileClaimWriterHoldsLock, withStatusFixture } from './wp11-claim-status-rls.fixture';
import {
  evidenceRows,
  loadCommand,
  noFeeAudits,
  role,
  withNoFeeGrants,
} from './no-fee-evidence-rls.test-support';

test('no-fee evidence restricted-role suite', async suite => {
  await withStatusFixture(suite, async fixture => {
    await withNoFeeGrants(fixture, async () => {
      await suite.test(
        'no-fee evidence: one row per claim, an audit per change, read-back of reason and date only',
        { timeout: 30_000 },
        async () => {
          const command = await loadCommand();
          const { mintTestTenantAuthority, readNoFeeEvidenceForAssignedStaff } = command;
          const { saveNoFeeEvidenceCore } = command;
          const claimId = await fixture.newClaim('negotiation', fixture.staffId);
          const authority = mintTestTenantAuthority(KS_TENANT_ID, {
            userId: fixture.staffId,
            role: 'staff',
          });

          const first = await saveNoFeeEvidenceCore(authority, {
            claimId,
            reasonCode: 'no_recovery',
          });
          const second = await saveNoFeeEvidenceCore(authority, {
            claimId,
            reasonCode: 'not_billable_under_recovery_scope',
          });

          assert.equal(first.ok, true);
          assert.equal(second.ok, true);
          assert.deepEqual(await evidenceRows(fixture, claimId), [
            { reasonCode: 'not_billable_under_recovery_scope', documentedById: fixture.staffId },
          ]);
          assert.deepEqual(
            (await noFeeAudits(fixture, claimId)).map(({ actorId, metadata }) => ({
              actorId,
              metadata,
            })),
            [
              {
                actorId: fixture.staffId,
                metadata: { reasonCode: 'no_recovery', previousReasonCode: null },
              },
              {
                actorId: fixture.staffId,
                metadata: {
                  reasonCode: 'not_billable_under_recovery_scope',
                  previousReasonCode: 'no_recovery',
                },
              },
            ]
          );

          const readBack = await readNoFeeEvidenceForAssignedStaff(authority, claimId);
          assert.deepEqual(Object.keys(readBack ?? {}).sort(), ['documentedAt', 'reasonCode']);
          assert.equal(readBack?.reasonCode, 'not_billable_under_recovery_scope');
          assert.ok(second.ok && readBack?.documentedAt === second.evidence.documentedAt);

          const peer = mintTestTenantAuthority(KS_TENANT_ID, {
            userId: fixture.peerStaffId,
            role: 'staff',
          });
          assert.equal(await readNoFeeEvidenceForAssignedStaff(peer, claimId), null);
        }
      );

      await suite.test(
        'no-fee evidence rolls back when its audit row cannot be written',
        { timeout: 30_000 },
        async t => {
          const { mintTestTenantAuthority, saveNoFeeEvidenceCore } = await loadCommand();
          const claimId = await fixture.newClaim('negotiation', fixture.staffId);
          const authority = mintTestTenantAuthority(KS_TENANT_ID, {
            userId: fixture.staffId,
            role: 'staff',
          });
          const failureCodes: unknown[] = [];
          t.mock.method(console, 'error', (_message: unknown, error: unknown) => {
            if (
              error instanceof Error &&
              error.cause &&
              typeof error.cause === 'object' &&
              'code' in error.cause
            ) {
              failureCodes.push(error.cause.code);
            }
          });
          // withStatusFixture grants INSERT on audit_log to the shared role; take it away for this
          // one command so the audit insert fails inside the evidence transaction, then restore it.
          await fixture.adminDb.execute(sql.raw(`revoke insert on table "audit_log" from ${role}`));
          let result: Awaited<ReturnType<typeof saveNoFeeEvidenceCore>>;
          try {
            result = await saveNoFeeEvidenceCore(authority, { claimId, reasonCode: 'no_recovery' });
          } finally {
            await fixture.adminDb.execute(sql.raw(`grant insert on table "audit_log" to ${role}`));
          }

          assert.deepEqual(result, { ok: false, code: 'transaction_failed' });
          assert.deepEqual(failureCodes, ['42501']);
          assert.deepEqual(await evidenceRows(fixture, claimId), []);
          assert.deepEqual(await noFeeAudits(fixture, claimId), []);
        }
      );

      await suite.test(
        'no-fee read-back refuses a same-branch peer and a revoked assignee',
        { timeout: 30_000 },
        async () => {
          const {
            mintTestTenantAuthority,
            saveNoFeeEvidenceCore,
            readNoFeeEvidenceForAssignedStaff,
          } = await loadCommand();
          const branchId = fixture.newId('no_fee_branch');
          const claimId = await fixture.newClaim('negotiation', fixture.staffId);
          try {
            await fixture.adminDb
              .insert(branches)
              .values({ id: branchId, tenantId: KS_TENANT_ID, name: branchId, slug: branchId });
            await fixture.adminDb
              .update(user)
              .set({ branchId })
              .where(inArray(user.id, [fixture.staffId, fixture.peerStaffId]));
            await fixture.adminDb.update(claims).set({ branchId }).where(eq(claims.id, claimId));
            const authority = (userId: string) =>
              mintTestTenantAuthority(KS_TENANT_ID, { userId, role: 'staff', branchId });
            const assigned = authority(fixture.staffId);
            const peer = authority(fixture.peerStaffId);
            const saved = await saveNoFeeEvidenceCore(assigned, {
              claimId,
              reasonCode: 'no_recovery',
            });
            assert.equal(saved.ok, true);
            assert.ok(saved.ok);
            assert.deepEqual(
              await readNoFeeEvidenceForAssignedStaff(assigned, claimId),
              saved.evidence
            );
            const beforeEvidence = await evidenceRows(fixture, claimId);
            const beforeAudits = await noFeeAudits(fixture, claimId);
            assert.equal(await readNoFeeEvidenceForAssignedStaff(peer, claimId), null);
            assert.deepEqual(
              await saveNoFeeEvidenceCore(peer, {
                claimId,
                reasonCode: 'not_billable_under_recovery_scope',
              }),
              { ok: false, code: 'not_found' }
            );
            assert.deepEqual(await evidenceRows(fixture, claimId), beforeEvidence);
            assert.deepEqual(await noFeeAudits(fixture, claimId), beforeAudits);
            await fixture.adminDb
              .update(claims)
              .set({ staffId: fixture.peerStaffId })
              .where(eq(claims.id, claimId));
            assert.equal(await readNoFeeEvidenceForAssignedStaff(assigned, claimId), null);
            assert.deepEqual(
              await readNoFeeEvidenceForAssignedStaff(peer, claimId),
              saved.evidence
            );
          } finally {
            await fixture.adminDb
              .update(claims)
              .set({ branchId: null })
              .where(eq(claims.id, claimId));
            await fixture.adminDb
              .update(user)
              .set({ branchId: null })
              .where(inArray(user.id, [fixture.staffId, fixture.peerStaffId]));
            await fixture.adminDb.delete(branches).where(eq(branches.id, branchId));
          }
        }
      );

      await suite.test(
        'no-fee evidence refuses non-assignees, other branches and other tenants without a write',
        { timeout: 30_000 },
        async () => {
          const command = await loadCommand();
          const { mintTestTenantAuthority, readNoFeeEvidenceForAssignedStaff } = command;
          const { saveNoFeeEvidenceCore } = command;
          const peerClaim = await fixture.newClaim('negotiation', fixture.peerStaffId);
          const unassignedClaim = await fixture.newClaim('negotiation', null);
          const ownClaim = await fixture.newClaim('negotiation', fixture.staffId);
          const staff = (tenantId: string, branchId: string | null = null) =>
            mintTestTenantAuthority(tenantId, { userId: fixture.staffId, role: 'staff', branchId });

          const cases = [
            { label: 'peer assignee', authority: staff(KS_TENANT_ID), claimId: peerClaim },
            { label: 'unassigned', authority: staff(KS_TENANT_ID), claimId: unassignedClaim },
            {
              label: 'other branch',
              authority: staff(KS_TENANT_ID, 'branch-outside'),
              claimId: ownClaim,
            },
            { label: 'other tenant', authority: staff(MK_TENANT_ID), claimId: ownClaim },
          ];
          for (const { label, authority, claimId } of cases) {
            const result = await saveNoFeeEvidenceCore(authority, {
              claimId,
              reasonCode: 'no_recovery',
            });
            assert.deepEqual(result, { ok: false, code: 'not_found' }, label);
            assert.equal(await readNoFeeEvidenceForAssignedStaff(authority, claimId), null, label);
          }
          for (const claimId of [peerClaim, unassignedClaim, ownClaim]) {
            assert.deepEqual(await evidenceRows(fixture, claimId), []);
            assert.deepEqual(await noFeeAudits(fixture, claimId), []);
          }
        }
      );

      await suite.test(
        'no-fee evidence rechecks the assignee under the claim lock',
        { timeout: 30_000 },
        async t => {
          const { mintTestTenantAuthority, saveNoFeeEvidenceCore } = await loadCommand();
          const claimId = await fixture.newClaim('negotiation', fixture.staffId);
          const authority = mintTestTenantAuthority(KS_TENANT_ID, {
            userId: fixture.staffId,
            role: 'staff',
          });

          // A concurrent writer holds the claim row and reassigns it; the command waits on the
          // claim lock, then sees the committed assignee and refuses.
          const result = await whileClaimWriterHoldsLock(
            fixture,
            t.signal,
            async tx => {
              await tx
                .update(claims)
                .set({ staffId: fixture.peerStaffId })
                .where(eq(claims.id, claimId));
            },
            () => saveNoFeeEvidenceCore(authority, { claimId, reasonCode: 'no_recovery' })
          );

          assert.deepEqual(result, { ok: false, code: 'not_found' });
          assert.deepEqual(await evidenceRows(fixture, claimId), []);
          assert.deepEqual(await noFeeAudits(fixture, claimId), []);
        }
      );
    });
  });
});
