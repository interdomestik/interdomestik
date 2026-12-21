import assert from 'node:assert/strict';
import test from 'node:test';
import { readBuiltFacts } from './journal-schema-parity.reader';
import { proveOfficeRevisionAudience } from './office-revision-audience.proof';
import { scratchServerMissing } from './pg/scratch-database';
import { runtime } from './runtime-grants-fixture';
import { insert, uid, type Row } from './sponsor-seed.test-support';
import { adminOf, asPrincipal, deciderOf, staffOf } from './wp09-import.fixture';
import { denied, withWp18 } from './wp18-import-rls.harness';
import { addActor, decideDirect, directList, grant, submitDirect } from './wp18-import.fixture';

test('0129 reconciles the WP18 audience through upgrade, contention and removal', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await proveOfficeRevisionAudience();
});

test('WP-18 real provisioner, invoker evidence and direct restricted SQL', async t => {
  await withWp18(t, async ({ owner, db, a, b, staff, admin, submit, list, row, read }) => {
    await t.test(
      'registered flags, four policies, invoker-only guard and no collateral grants',
      async () => {
        const facts = await owner.begin(tx => readBuiltFacts(tx));
        const revisionPair = [...facts].filter(([key]) => key.includes('"wp18_revision_'));
        assert.equal(revisionPair.length, 2);
        assert.ok(revisionPair.every(([, value]) => value.includes(' to ["wp18-validated"] ')));
        const managed = [...facts]
          .filter(
            ([key]) =>
              key.includes('wp18_') ||
              key.includes('interdomestik_apply_runtime_grants(') ||
              (key.includes('"membership_import_receipts"') && /^(fk |rls-force )/u.test(key))
          )
          .filter(([key]) => !key.startsWith('check ') && !key.startsWith('unique '));
        assert.equal(managed.length, 16);
        t.diagnostic(
          JSON.stringify(
            managed.map(([key, value]) => ({
              key,
              value,
              migration:
                key.includes('"wp18_revision_') ||
                key.includes('interdomestik_apply_runtime_grants(')
                  ? '0129_office_registration'
                  : '0127_wp18_import_decisions',
            }))
          )
        );
        const [r] =
          await db`select relrowsecurity,relforcerowsecurity from pg_class where oid='public.membership_import_receipts'::regclass`;
        assert.deepEqual(r, { relrowsecurity: true, relforcerowsecurity: true });
        const policies =
          await db`select polname from pg_policy where left(polname,5)='wp18_' order by 1`;
        assert.deepEqual(
          policies.map(p => p.polname),
          [
            'wp18_receipt_append',
            'wp18_receipt_read',
            'wp18_revision_approve',
            'wp18_revision_read',
          ]
        );
        const [guard] =
          await db`select prosecdef,has_function_privilege(${runtime},oid,'EXECUTE') as executable from pg_proc
        where oid='public.wp18_import_commit_guard()'::regprocedure`;
        assert.deepEqual(guard, { prosecdef: false, executable: false });
        const extra =
          await db`select rolname from pg_roles where (rolname in ('anon','authenticated','service_role')
        or rolname like 'interdomestik_k1_%') and has_any_column_privilege(oid,'public.membership_import_receipts','SELECT,INSERT,UPDATE,REFERENCES')`;
        assert.equal(extra.length, 0);
      }
    );
    await t.test(
      'unassigned, inverted, wrong role, missing settings, mismatched home, actor or target',
      async () => {
        const spare = await addActor(db, a, 'staff');
        await grant(db, a, spare, 'decision', 'direct');
        await grant(db, a, spare, 'import', 'broker');
        const nondelegated = await addActor(db, a, 'tenant_admin');
        await grant(db, a, nondelegated, 'import', 'direct');
        for (const p of [
          {},
          admin,
          adminOf(a),
          { ...admin, actor: nondelegated },
          staffOf(b),
          deciderOf(b),
          { ...staff, actor: spare },
          { ...staff, actor: '' },
          { ...staff, tenant: ' ' },
          { ...staff, home: b.tenant },
          ...[
            'member',
            'agent',
            'branch_manager',
            'admin',
            'super_admin',
            'auditor',
            'global_support',
            '',
          ].map(role => ({ ...staff, role })),
        ]) {
          assert.equal((await read(p)).length, 0);
          await assert.rejects(
            asPrincipal(db, p, tx => submitDirect(tx, a)),
            denied
          );
        }
        for (const patch of Array.of<Row>(
          { source_key: 'broker' },
          {
            origin: 'prior_paid_company',
            source_key: null,
            sponsor_id: b.sponsors,
            term_id: b.sponsor_terms,
            contract_year_id: b.year,
          },
          { legal_entity_id: b.entity },
          { tenant_id: b.tenant },
          { submitted_by: a.user }
        )) {
          await assert.rejects(submit(patch), denied);
        }
        for (const p of [staff, adminOf(a), deciderOf(b), { ...admin, actor: nondelegated }]) {
          assert.equal(
            await asPrincipal(db, p, tx =>
              decideDirect(tx, a, list.id, p.actor, a.decide, 'approved')
            ),
            false
          );
        }
        assert.equal((await read(staff)).length, 1);
        await assert.rejects(
          asPrincipal(db, staff, tx =>
            insert(tx, 'membership_import_rows', { ...row, id: uid(), source_row: 2 })
          ),
          denied
        );
        await assert.rejects(
          asPrincipal(
            db,
            admin,
            tx => tx`update membership_import_lists set row_count=2 where id=${list.id}`
          ),
          denied
        );
        await assert.rejects(
          asPrincipal(db, admin, tx =>
            decideDirect(tx, a, list.id, a.other, a.otherGrant, 'approved')
          ),
          denied
        );
      }
    );
    await t.test('historical verifier and promoted submitter cannot decide', async () => {
      const historical = await db.begin(tx => directList(tx, a, { verified_by: a.decider }));
      await assert.rejects(
        asPrincipal(db, admin, tx =>
          decideDirect(tx, a, historical.list.id, a.decider, a.decide, 'approved')
        ),
        denied
      );
      const promotion = await grant(db, a, a.staff, 'decision', 'direct');
      await db`update "user" set role='tenant_admin' where id=${a.staff}`;
      assert.equal((await read(staff)).length, 0);
      await assert.rejects(
        asPrincipal(db, { ...staff, role: 'tenant_admin' }, tx =>
          decideDirect(tx, a, list.id, a.staff, promotion, 'approved')
        ),
        denied
      );
      await db`update "user" set role='staff' where id=${a.staff}`;
    });
  });
});
