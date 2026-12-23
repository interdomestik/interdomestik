import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ids } from './k1-role-writer.fixture';
import {
  approveIdentityClass,
  attestOperators,
  evidenceRef,
  fulfillmentEffects,
  issueScope,
  office,
  officeCast,
  officeCommand,
  seedOffice,
  skopjeDay,
  withOfficeLogin,
} from './office-registration.fixture';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));

test('office registration stays dormant, then registers and suspends one member through the commands', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withScratchDatabase(
    'office_flow',
    async (admin, _, url) => {
      await migrateJournal(admin, migrations);
      const sessions = await seedOffice(admin);
      const cast = officeCast(sessions);
      await withOfficeLogin(admin, url, 'scope_issuer', async issuer =>
        withOfficeLogin(admin, url, 'call', async call => {
          // Owner/DPO gate: no identity-class approval, no scope and no command.
          await assert.rejects(issueScope(admin, issuer), {
            code: 'PO101',
            message: 'Office identity class not approved',
          });
          await assert.rejects(attestOperators(issuer), { code: 'PO101' });
          await approveIdentityClass(admin);
          await attestOperators(issuer);
          // A captured or attested provenance is never overwritten by a second baseline.
          await assert.rejects(attestOperators(issuer, [office.recorder]), {
            code: 'PO105',
            message: 'Office operator already has provenance',
          });
          const { scope, registration } = await issueScope(admin, issuer);
          assert.deepEqual(
            [
              ...(await admin`SELECT staff_user_id, capacity, approved_by, evidence_ref
              FROM membership_import_assignments ORDER BY capacity DESC`),
            ],
            [
              {
                staff_user_id: office.recorder,
                capacity: 'import',
                approved_by: office.reviewer,
                evidence_ref: `office_scope:${scope}`,
              },
              {
                staff_user_id: office.decider,
                capacity: 'decision',
                approved_by: office.reviewer,
                evidence_ref: `office_scope:${scope}`,
              },
            ]
          );

          const paid = await skopjeDay(admin, 30);
          const ref = evidenceRef();
          const submission = {
            registrationId: registration,
            expectedRevision: 0,
            memberName: office.name,
            memberEmail: office.email,
            evidenceClass: 'receipt',
            evidenceRef: ref,
            sourcePaidThrough: paid,
          };
          const preview = (request: Record<string, string | number>, actor = cast.recorder) =>
            call`SELECT public.office_registration_preview(${ids.pilot}, ${actor.id}, ${actor.session},
              ${call.json(request)}::jsonb) AS preview`;
          assert.equal((await preview(submission))[0]?.preview.outcome, 'valid');
          await assert.rejects(
            preview(submission, { id: office.colleague, session: sessions.colleague }),
            {
              code: 'PO103',
            }
          );
          await assert.rejects(preview({ ...submission, memberEmail: 'other@example.invalid' }), {
            code: 'PO103',
            message: 'Office mailbox is outside the authorized subject',
          });
          assert.equal(
            (await admin`SELECT count(*)::int AS n FROM membership_import_lists`)[0]?.n,
            0
          );

          const key = randomUUID();
          assert.deepEqual(
            (await officeCommand(call, cast.recorder, 'submit', submission, key))[0]?.result,
            {
              outcome: 'applied',
              registrationId: registration,
              state: 'pending',
              revision: 1,
            }
          );
          assert.deepEqual(
            (await officeCommand(call, cast.recorder, 'submit', submission, key))[0]?.result,
            {
              outcome: 'replayed',
              registrationId: registration,
            }
          );
          await assert.rejects(
            officeCommand(
              call,
              cast.recorder,
              'submit',
              { ...submission, memberName: 'Other Synthetic' },
              key
            ),
            { code: 'PO105', message: 'Office operation key names a different request' }
          );
          const receipt = (operationKey: string, actor = cast.recorder) =>
            call.begin(async tx => {
              const [row] =
                await tx`SELECT public.office_registration_receipt(${ids.pilot}, ${actor.id},
                ${actor.session}, ${operationKey}::uuid, 'submit',
                ${tx.json(submission)}::jsonb) AS receipt`;
              return row?.receipt;
            });
          assert.equal(await receipt(key), true);
          assert.equal(await receipt(randomUUID()), null);
          // The receipt lookup takes the command's authority: a colleague learns nothing.
          await assert.rejects(
            receipt(key, { id: office.colleague, session: sessions.colleague }),
            {
              code: 'PO103',
            }
          );

          const [list] =
            await admin`SELECT l.origin, l.source_key, l.submitted_by, l.verified_by, l.row_count,
              l.decision, r.stable_identity_key, r.stable_identity_namespace, r.review_facts, r.fulfillment_state
            FROM membership_import_lists l JOIN membership_import_rows r ON r.list_id = l.id`;
          assert.deepEqual(
            { ...list },
            {
              origin: 'prior_paid_individual',
              source_key: `office:${scope}`,
              submitted_by: office.recorder,
              verified_by: office.recorder,
              row_count: 1,
              decision: null,
              stable_identity_key: null,
              stable_identity_namespace: null,
              review_facts: {},
              fulfillment_state: 'pending',
            }
          );

          // The recorder cannot review the proof; the reviewer must re-key matching evidence.
          const proof = {
            registrationId: registration,
            expectedRevision: 1,
            evidenceRef: ref,
            sourcePaidThrough: paid,
          };
          await assert.rejects(officeCommand(call, cast.recorder, 'verify_proof', proof), {
            code: 'PO103',
          });
          await assert.rejects(
            officeCommand(call, cast.reviewer, 'verify_proof', {
              ...proof,
              evidenceRef: evidenceRef(),
            }),
            {
              code: 'PO105',
              message: 'Office proof does not match the submitted evidence',
            }
          );
          await officeCommand(call, cast.reviewer, 'verify_proof', proof);
          await assert.rejects(
            officeCommand(call, cast.reviewer, 'approve_and_fulfill', {
              registrationId: registration,
              expectedRevision: 2,
            }),
            { code: 'PO103' }
          );
          assert.deepEqual(
            (
              await officeCommand(call, cast.decider, 'approve_and_fulfill', {
                registrationId: registration,
                expectedRevision: 2,
              })
            )[0]?.result,
            { outcome: 'applied', registrationId: registration, state: 'registered', revision: 3 }
          );
          assert.deepEqual(await fulfillmentEffects(admin, registration), {
            journal: 1,
            approvals: 1,
            consumed: 1,
            profiles: 1,
            fences: 1,
            periods: 1,
            bound: 1,
            audits: 1,
            receipts: 1,
          });
          const [member] =
            await admin`SELECT u.role, u."emailVerified" AS verified, u.tenant_id, u.branch_id,
              (SELECT count(*)::int FROM account a WHERE a."userId" = u.id) AS accounts,
              (SELECT count(*)::int FROM "session" s WHERE s."userId" = u.id) AS sessions,
              to_char(p.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(p.ends_before - 1, 'YYYY-MM-DD') AS paid_through
            FROM "user" u JOIN membership_periods p ON p.member_user_id = u.id WHERE u.email = ${office.email}`;
          assert.deepEqual(
            { ...member },
            {
              role: 'member',
              verified: false,
              tenant_id: ids.pilot,
              branch_id: ids.branch,
              accounts: 0,
              sessions: 0,
              starts_on: await skopjeDay(admin, 0),
              paid_through: paid,
            }
          );

          const binding = async () =>
            (
              await call`SELECT public.office_registration_binding(${ids.pilot}, ${cast.decider.id}, ${cast.decider.session},
              ${registration}::uuid) AS binding`
            )[0]?.binding;
          assert.deepEqual(
            (({
              listApproved,
              latestJournalEvent,
              memberVerified,
              evidenceVerified,
              sourceAvailable,
            }) => ({
              listApproved,
              latestJournalEvent,
              memberVerified,
              evidenceVerified,
              sourceAvailable,
            }))(await binding()),
            {
              listApproved: true,
              latestJournalEvent: 'approved',
              memberVerified: true,
              evidenceVerified: true,
              sourceAvailable: true,
            }
          );

          const suspend = {
            registrationId: registration,
            expectedRevision: 3,
            reasonCode: 'evidence_withdrawn',
          };
          await assert.rejects(officeCommand(call, cast.recorder, 'suspend', suspend), {
            code: 'PO103',
          });
          const suspendKey = randomUUID();
          await officeCommand(call, cast.decider, 'suspend', suspend, suspendKey);
          assert.equal((await binding()).latestJournalEvent, 'revoked');
          assert.deepEqual(
            (await officeCommand(call, cast.decider, 'suspend', suspend, suspendKey))[0]?.result,
            {
              outcome: 'replayed',
              registrationId: registration,
            }
          );
          assert.equal((await fulfillmentEffects(admin, registration)).journal, 2);
          // First slice ends at suspension: no transition leaves it (restoration is a later PR).
          await assert.rejects(
            officeCommand(call, cast.decider, 'approve_and_fulfill', {
              registrationId: registration,
              expectedRevision: 4,
            }),
            { code: 'PO105' }
          );
          assert.deepEqual(
            [...(await admin`SELECT state, revision, suspension_reason FROM office_registrations`)],
            [{ state: 'suspended', revision: 4, suspension_reason: 'evidence_withdrawn' }]
          );
        })
      );
    },
    { loopbackOnly: true }
  );
});
