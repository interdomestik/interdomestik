import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { proveOfficePools } from './office-pool.fixture';
import { ids, roleCommand, seedK1Session, withK1Login } from './k1-role-writer.fixture';
import {
  advanceTo,
  approveIdentityClass,
  attestOperators,
  evidenceRef,
  issueScope,
  office,
  officeCast,
  officeCommand,
  seedOffice,
  skopjeDay,
  withOfficeLogin,
} from './office-registration.fixture';
import { executeOfficeRegistration } from '../src/office-registration-command';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));
const denied = { code: 'PO103' };

test('office commands bind one subject, named operators, role provenance and the K1 office source', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withScratchDatabase(
    'office_bounds',
    async (admin, _, url) => {
      await migrateJournal(admin, migrations);
      const sessions = await seedOffice(admin);
      const cast = officeCast(sessions);
      await approveIdentityClass(admin);
      await withOfficeLogin(admin, url, 'scope_issuer', async issuer =>
        withOfficeLogin(admin, url, 'call', async call => {
          // Missing provenance is refused, never defaulted to an owner baseline.
          await attestOperators(issuer);
          await assert.rejects(
            issueScope(admin, issuer, {
              recorder: office.colleague,
              email: 'other.subject@example.invalid',
            }),
            { code: 'PO103', message: 'Office operator provenance missing' }
          );
          // Round-1 decision 4: the decider promotes a previously unnamed member to staff through
          // the real K1 writer before any scope exists. The capture records the decider as grantor,
          // the owner cannot overwrite it with a baseline, and issuance refuses that recorder.
          await withK1Login(admin, url, 'role_call', async k1 => {
            assert.equal(await roleCommand(k1, { target: ids.clerk, role: 'staff' }), true);
          });
          assert.deepEqual(
            [
              ...(await admin`SELECT version, grantor_id, staff_provenance, staff_grantor_id
              FROM office_operator_role_versions WHERE user_id = ${ids.clerk}`),
            ],
            [
              {
                version: 1,
                grantor_id: office.decider,
                staff_provenance: 'k1_grant',
                staff_grantor_id: office.decider,
              },
            ]
          );
          await assert.rejects(attestOperators(issuer, [ids.clerk]), { code: 'PO105' });
          await assert.rejects(
            issueScope(admin, issuer, {
              recorder: ids.clerk,
              email: 'other.subject@example.invalid',
            }),
            { code: 'PO103', message: 'Office recorder provenance refused' }
          );
          // Round-2 blocker 4 (Astra's sequence): the decider promotes an agent to staff (the agent
          // assignment is preserved), then another administrator revokes that secondary agent
          // assignment. The latest mutation actor is the other admin, but the staff provenance
          // still names the decider, so issuance still refuses this recorder.
          await withK1Login(admin, url, 'role_call', async k1 => {
            assert.equal(
              await roleCommand(k1, { target: ids.primaryPromoteAgent, role: 'staff' }),
              true
            );
            assert.equal(
              await roleCommand(k1, {
                actor: ids.admin2,
                session: ids.adminSession2,
                target: ids.primaryPromoteAgent,
                operation: 'revoke',
                role: 'agent',
              }),
              true
            );
          });
          assert.deepEqual(
            [
              ...(await admin`SELECT version, grantor_id, staff_provenance, staff_grantor_id
              FROM office_operator_role_versions WHERE user_id = ${ids.primaryPromoteAgent}`),
            ],
            [
              {
                version: 2,
                grantor_id: ids.admin2,
                staff_provenance: 'k1_grant',
                staff_grantor_id: office.decider,
              },
            ]
          );
          await assert.rejects(
            issueScope(admin, issuer, {
              recorder: ids.primaryPromoteAgent,
              email: 'other.subject@example.invalid',
            }),
            { code: 'PO103', message: 'Office recorder provenance refused' }
          );
          // Neighbouring control: the same operators admit an independently attested recorder.
          const first = await issueScope(admin, issuer);
          // With both operators attested, only the separation constraint is left to refuse the
          // nominated converter as the reviewer.
          await attestOperators(issuer, [office.colleague, office.converter]);
          await assert.rejects(
            issueScope(admin, issuer, {
              email: 'second.subject@example.invalid',
              recorder: office.colleague,
              reviewer: office.converter,
            }),
            { code: '23514', constraint_name: 'office_registration_scope_operators_ck' }
          );
          const other = await issueScope(admin, issuer, {
            email: 'second.subject@example.invalid',
            recorder: office.colleague,
          });

          // The requested authority tenant must be the registration's (round-1 blocker 6).
          await assert.rejects(
            officeCommand(
              call,
              cast.recorder,
              'submit',
              { registrationId: first.registration, expectedRevision: 0 },
              randomUUID(),
              ids.other
            ),
            { code: 'PO103', message: 'Office tenant refused' }
          );

          // A same-branch colleague and a second, internally valid registration have no target.
          const paid = await skopjeDay(admin, 30);
          const submission = (registration: string, email: string = office.email) => ({
            registrationId: registration,
            expectedRevision: 0,
            memberName: office.name,
            memberEmail: email,
            evidenceClass: 'receipt',
            evidenceRef: evidenceRef(),
            sourcePaidThrough: paid,
          });
          const colleague = { id: office.colleague, session: sessions.colleague };
          await assert.rejects(
            officeCommand(call, colleague, 'submit', submission(first.registration)),
            denied
          );
          await assert.rejects(
            officeCommand(
              call,
              cast.recorder,
              'submit',
              submission(other.registration, 'second.subject@example.invalid')
            ),
            denied
          );
          await assert.rejects(
            officeCommand(
              call,
              cast.recorder,
              'submit',
              submission(first.registration, 'Synthetic.Member@example.invalid')
            ),
            { code: 'PO105' }
          );
          await assert.rejects(
            officeCommand(
              call,
              cast.recorder,
              'submit',
              submission(first.registration, 'free.address@example.invalid')
            ),
            { code: 'PO103', message: 'Office mailbox is outside the authorized subject' }
          );
          assert.equal(
            (await admin`SELECT count(*)::int AS n FROM membership_import_lists`)[0]?.n,
            0
          );

          // Neutral mailbox collision: a non-office active row holds the same alias in this tenant.
          const [{ alias }] = await admin<{ alias: string }[]>`
            SELECT public.office_mailbox_commitment(${ids.pilot}, 'second.subject@example.invalid') AS alias`;
          const foreign = `office-test-foreign-${randomUUID()}`;
          await admin.begin(async tx => {
            await tx`INSERT INTO membership_import_lists (id, tenant_id, legal_entity_id, origin, source_key,
              upload_key, upload_position, upload_list_count, upload_fingerprint, template_version,
              canonicalization_version, digest, row_count, submitted_by, submitted_at, verified_by, verified_at)
              VALUES (${foreign}, ${ids.pilot}, ${office.entity}, 'prior_paid_individual', 'test-source',
                ${foreign}, 1, 1, ${alias}, 't', 'v', ${alias}, 1, ${office.converter}, now(), ${office.converter}, now())`;
            await tx`INSERT INTO membership_import_rows (id, tenant_id, legal_entity_id, list_id, origin,
              source_row, email_alias_key, evidence_class, evidence_ref, source_paid_through)
              VALUES (${foreign + '-row'}, ${ids.pilot}, ${office.entity}, ${foreign}, 'prior_paid_individual',
                1, ${alias}, 'receipt', ${evidenceRef()}, current_date + 30)`;
          });
          const otherRecorder = { id: office.colleague, session: sessions.colleague };
          await assert.rejects(
            officeCommand(
              call,
              otherRecorder,
              'submit',
              submission(other.registration, 'second.subject@example.invalid')
            ),
            { code: '23505', constraint_name: 'membership_import_rows_active_alias_uq' }
          );
          assert.deepEqual(
            [
              ...(await admin`SELECT state, revision FROM office_registrations WHERE id = ${other.registration}`),
            ],
            [{ state: 'authorized', revision: 0 }]
          );

          // Genuine K1 mutations of a named operator invalidate the pinned version, even though the
          // operator ends as staff again with a fresh session on the same ID.
          await advanceTo(admin, call, cast, first.registration, 'pending');
          await withK1Login(admin, url, 'role_call', async k1 => {
            const change = { target: office.reviewer, role: 'agent' };
            assert.equal(await roleCommand(k1, change), true);
            assert.equal(await roleCommand(k1, { ...change, operation: 'revoke' }), true);
          });
          await seedK1Session(admin, office.reviewer, sessions.reviewer);
          const [proofRow] =
            await admin`SELECT r.evidence_ref, to_char(r.source_paid_through, 'YYYY-MM-DD') AS paid
            FROM membership_import_rows r JOIN office_registrations g ON g.row_id = r.id WHERE g.id = ${first.registration}`;
          const proof = {
            registrationId: first.registration,
            expectedRevision: 1,
            evidenceRef: proofRow?.evidence_ref,
            sourcePaidThrough: proofRow?.paid,
          };
          await assert.rejects(officeCommand(call, cast.reviewer, 'verify_proof', proof), {
            code: 'PO103',
            message: 'Office operator role changed since authorization',
          });

          // Ordinary runtime, the office login and the K1 roster login stay outside every path.
          await withK1Login(admin, url, 'runtime', async runtime => {
            await assert.rejects(runtime`SELECT * FROM office_registrations`, { code: '42501' });
            await assert.rejects(
              officeCommand(runtime, cast.recorder, 'submit', submission(first.registration)),
              {
                code: '42501',
              }
            );
          });
          await assert.rejects(call`SELECT * FROM office_registration_scopes`, { code: '42501' });
          await assert.rejects(
            call`SELECT public.k1_provision_office_member(NULL, NULL, NULL, NULL, NULL, NULL)`,
            {
              code: '42501',
            }
          );
          await assert.rejects(
            issuer`SELECT public.office_registration_execute(NULL, NULL, NULL, NULL, NULL, NULL)`,
            {
              code: '42501',
            }
          );
          await withK1Login(admin, url, 'roster_call', async roster => {
            await assert.rejects(
              roster`SELECT public.k1_provision_office_member(NULL, NULL, NULL, NULL, NULL, NULL)`,
              {
                code: '42501',
              }
            );
          });

          // Round-1 blocker 5: a login that also inherits K1 role management is closed before any
          // routine runs; the plain office login (control) reaches SQL and is refused there.
          const attempt = () =>
            executeOfficeRegistration(
              { id: office.colleague, sessionId: sessions.colleague, tenantId: ids.pilot },
              randomUUID(),
              'submit',
              submission(first.registration)
            );
          await proveOfficePools(admin, url, attempt, denied);
        })
      );
    },
    { loopbackOnly: true }
  );
});
