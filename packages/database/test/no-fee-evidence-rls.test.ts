import assert from 'node:assert/strict';
import test from 'node:test';

import { and, eq, sql } from 'drizzle-orm';

import { auditLog, claimRecoveryNoFeeEvidence, claims } from '../src/schema';
import { grantTablePrivileges } from './activity-access-rls.support';
import { grantColumnPrivileges } from './column-grants.support';
import { quoteIdentifier, TEST_DB_ROLE } from './rls-test-connection';
import { KS_TENANT_ID, MK_TENANT_ID } from './s8-claim-restricted-rls.fixture';
import {
  whileClaimWriterHoldsLock,
  withStatusFixture,
  type StatusFixture,
} from './wp11-claim-status-rls.fixture';

const role = quoteIdentifier(TEST_DB_ROLE);

async function loadCommand() {
  const [{ mintTestTenantAuthority }, command] = await Promise.all([
    import('../src/testing/tenant-authority'),
    import('../../domain-claims/src/staff-claims/save-no-fee-evidence'),
  ]);
  return { mintTestTenantAuthority, ...command };
}

/** The no-fee writer's runtime grants (runtime-grants.md), revoked again after the test. */
async function withNoFeeGrants(fixture: StatusFixture, run: () => Promise<void>) {
  const revokeInsert = await grantTablePrivileges(fixture.adminDb, [
    ['insert', 'claim_recovery_no_fee_evidence'],
  ]);
  let revokeColumns: (() => Promise<void>) | undefined;
  try {
    revokeColumns = await grantColumnPrivileges(fixture.adminDb, [
      [
        'update',
        'claim_recovery_no_fee_evidence',
        ['reason_code', 'reason', 'documented_by_id', 'documented_at', 'updated_at'],
      ],
    ]);
    await run();
  } finally {
    try {
      await revokeColumns?.();
    } finally {
      await revokeInsert();
    }
  }
}

async function evidenceRows(fixture: StatusFixture, claimId: string) {
  return fixture.adminDb
    .select({
      reasonCode: claimRecoveryNoFeeEvidence.reasonCode,
      documentedById: claimRecoveryNoFeeEvidence.documentedById,
    })
    .from(claimRecoveryNoFeeEvidence)
    .where(eq(claimRecoveryNoFeeEvidence.claimId, claimId));
}

async function noFeeAudits(fixture: StatusFixture, claimId: string) {
  const rows = await fixture.adminDb
    .select({ actorId: auditLog.actorId, metadata: auditLog.metadata })
    .from(auditLog)
    .where(and(eq(auditLog.entityId, claimId), eq(auditLog.action, 'claim.no_fee_evidence_saved')));
  // Two saves can share a millisecond; order by content (no_recovery sorts first).
  return rows.sort((a, b) =>
    JSON.stringify(a.metadata).localeCompare(JSON.stringify(b.metadata), 'en')
  );
}

test(
  'no-fee evidence: one row per claim, an audit per change, read-back of reason and date only',
  { timeout: 30_000 },
  async t => {
    await withStatusFixture(t, async fixture => {
      await withNoFeeGrants(fixture, async () => {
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
      });
    });
  }
);

test(
  'no-fee evidence rolls back when its audit row cannot be written',
  { timeout: 30_000 },
  async t => {
    await withStatusFixture(t, async fixture => {
      await withNoFeeGrants(fixture, async () => {
        const { mintTestTenantAuthority, saveNoFeeEvidenceCore } = await loadCommand();
        const claimId = await fixture.newClaim('negotiation', fixture.staffId);
        const authority = mintTestTenantAuthority(KS_TENANT_ID, {
          userId: fixture.staffId,
          role: 'staff',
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
        assert.deepEqual(await evidenceRows(fixture, claimId), []);
        assert.deepEqual(await noFeeAudits(fixture, claimId), []);
      });
    });
  }
);

test(
  'no-fee evidence refuses non-assignees, other branches and other tenants without a write',
  { timeout: 30_000 },
  async t => {
    await withStatusFixture(t, async fixture => {
      await withNoFeeGrants(fixture, async () => {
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
      });
    });
  }
);

test('no-fee evidence rechecks the assignee under the claim lock', { timeout: 30_000 }, async t => {
  await withStatusFixture(t, async fixture => {
    await withNoFeeGrants(fixture, async () => {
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
    });
  });
});
