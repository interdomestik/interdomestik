import assert from 'node:assert/strict';
import test from 'node:test';
import { readBuiltFacts } from './journal-schema-parity.reader';
import { proveOfficeRevisionAudience } from './office-revision-audience.proof';
import { scratchServerMissing } from './pg/scratch-database';
import { runtime } from './runtime-grants-fixture';
import { insert, uid, type Row, type Tx } from './sponsor-seed.test-support';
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
    await t.test(
      'delegated Billing can lock pilot rows but cannot edit either tenant',
      async () => {
        // K1 allows one permanent binding. Its activation scan requires a branch for every staff user.
        await db`UPDATE public."user" SET branch_id = ${b.branch} WHERE id = ${b.staff}`;
        await db`INSERT INTO public.pilot_role_binding (legacy_role_writers_closed, tenant_id, branch_id)
        VALUES (true, ${b.tenant}, ${b.branch})`;
        for (const scope of [a, b]) {
          for (const principal of [staffOf(scope), deciderOf(scope)]) {
            const billing = { ...principal, dbRole: 'interdomestik_office_billing_owner' };
            for (const [table, id] of [
              ['branches', scope.branch],
              ['legal_entities', scope.entity],
              ['user', principal.actor],
            ]) {
              const read = (tx: Tx) => tx`SELECT id FROM public.${tx(table)}
              WHERE tenant_id = ${scope.tenant} AND id = ${id}`;
              assert.equal((await asPrincipal(db, principal, read)).length, 1, table);
              await asPrincipal(db, billing, async tx => {
                const outside =
                  await tx`SELECT id FROM public.${tx(table)} WHERE tenant_id = ${a.tenant}`;
                assert.equal(outside.length, 0, table);
                if (scope === b) {
                  const locked = await tx`${read(tx)} FOR SHARE`;
                  assert.deepEqual(
                    locked.map(row => row.id),
                    [id],
                    table
                  );
                }
              });
            }
            // Use only granted columns. Billing cannot read "updatedAt", even in RETURNING.
            const branch = (tx: Tx) => tx`UPDATE public.branches SET is_active = false
            WHERE tenant_id = ${scope.tenant} AND id = ${scope.branch} RETURNING id`;
            const entity = (tx: Tx) => tx`UPDATE public.legal_entities SET is_active = false
            WHERE tenant_id = ${scope.tenant} AND id = ${scope.entity} RETURNING id`;
            const user = (tx: Tx) => tx`UPDATE public."user" SET "updatedAt" = clock_timestamp()
            WHERE tenant_id = ${scope.tenant} AND id = ${principal.actor} RETURNING id`;
            if (scope === a) {
              for (const update of [branch, entity, user]) {
                assert.equal((await asPrincipal(db, billing, update)).length, 0);
              }
              continue;
            }
            // The pilot branch's BEFORE trigger runs ahead of the RLS WITH CHECK.
            await assert.rejects(asPrincipal(db, billing, branch), {
              code: 'PK101',
              message: 'K1 pilot role store is closed',
            });
            await assert.rejects(asPrincipal(db, billing, entity), {
              ...denied,
              message: /row-level security policy .*for table "legal_entities"/u,
            });
            await assert.rejects(asPrincipal(db, billing, user), {
              ...denied,
              message: /row-level security policy .*for table "user"/u,
            });
          }
        }
      }
    );
  });
});
