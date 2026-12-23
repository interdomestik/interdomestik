import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { wp18Anchor } from '../../src/release-k1-pins';
import { sha256 } from '../../src/release-migrations';
import type { RuntimeGrantsPins } from '../../src/release-runtime-grants-expand';
import { runSequentially } from '../in-order';
import type { candidate, Fixture } from './release-foreign-owner.fixture';
import { proveCompatibleRevert } from './release-k1-reentry.proof';
import { assertLedger, assertRefusal } from './release-migration-fixture';

const throughWp18 = wp18Anchor.idx + 1;

export async function proveImportExpand(
  t: TestContext,
  fixture: Fixture,
  journal: ReturnType<typeof candidate>,
  {
    supabaseShaped,
    measureAcl,
    runtimeGrantsAclSha256,
    configure,
  }: {
    supabaseShaped: boolean;
    measureAcl: (idx: number) => Promise<RuntimeGrantsPins[string]>;
    runtimeGrantsAclSha256: RuntimeGrantsPins;
    configure: () => void;
  }
) {
  if (fixture.journal.entries.length >= throughWp18) {
    journal.writeJournal(journal.entries.slice(0, throughWp18));
    await t.test('0127 rejects both damaged anchors and removes default grants', () =>
      proveImportUpgrade(fixture, supabaseShaped)
    );
    const pins = await measureAcl(wp18Anchor.idx);
    runtimeGrantsAclSha256[wp18Anchor.tag] = { ...pins, final: sha256('wrong-final') };
    configure();
    assertRefusal(await fixture.run('expand'), 'RUNTIME_GRANTS_ACL_PIN_MISMATCH');
    await fixture.withOwner(owner => assertLedger(owner, fixture.journal, wp18Anchor.idx));
    runtimeGrantsAclSha256[wp18Anchor.tag] = pins;
    configure();
    assert.equal((await fixture.expand()).finalCount, throughWp18);
    // Repin the complete candidate before the caller expands any later migrations.
    journal.writeJournal();
    configure();
  }
}

export async function proveImportReentry(
  t: TestContext,
  fixture: Fixture,
  armed: string,
  supabaseShaped: boolean
) {
  if (fixture.journal.entries.length >= throughWp18) {
    await fixture.withOwner(async owner => {
      const [{ roles }] = await owner<{ roles: string }[]>`SELECT string_agg(
        CASE WHEN id = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(id)) END, ', ' ORDER BY id) AS roles
        FROM pg_policy p CROSS JOIN LATERAL unnest(p.polroles) id
        WHERE p.polrelid = 'public.membership_prior_paid_list_revisions'::regclass
          AND p.polname = 'wp18_revision_read'`;
      assert.ok(roles);
      await owner`ALTER POLICY wp18_revision_read ON public.membership_prior_paid_list_revisions TO interdomestik_k1_role_owner`;
      try {
        assertRefusal(await fixture.run('expand'), 'K1_EXPAND_SCHEMA_DIVERGENT');
      } finally {
        await owner.unsafe(
          `ALTER POLICY wp18_revision_read ON public.membership_prior_paid_list_revisions TO ${roles}`
        );
      }
    });
    if (supabaseShaped) await proveCompatibleRevert(t, fixture, armed);
  }
}

async function proveImportUpgrade(fixture: Fixture, supabaseShaped: boolean) {
  const statements = fixture.journal.migrations[wp18Anchor.idx].sql;
  const patch = statements.at(-1);
  assert.ok(patch?.includes('DO $wp18_runtime$'));
  const anchors = [
    "'pilot_role_binding', 'pilot_role_delegations', 'pilot_role_receipts', 'pilot_role_roster_approvals',",
    "'GRANT INSERT ON public.membership_cards TO %I',",
  ];
  await fixture.withOwner(async owner => {
    // These edits also change the definition MD5, so rejection does not isolate anchor counts.
    await runSequentially(anchors, async anchor => {
      await runSequentially(['missing', 'repeated'], async change => {
        await assert.rejects(
          owner.begin(async tx => {
            const [{ definition }] =
              await tx`select pg_get_functiondef('public.interdomestik_apply_runtime_grants(name)'::regprocedure) as definition`;
            assert.ok(definition.includes(anchor));
            const modified = definition.replace(
              anchor,
              change === 'missing' ? anchor.replace(',', ' ,') : anchor + '\n    ' + anchor
            );
            await tx.unsafe(modified);
            await tx.unsafe(patch!);
          }),
          /Runtime provisioner WP-18 preimage rejected/u
        );
      });
    });
    const rollback = new Error('rollback default ACL observation');
    await assert.rejects(
      owner.begin(async tx => {
        await tx`alter default privileges in schema public grant all on tables to public`;
        if (supabaseShaped)
          await tx`alter default privileges in schema public grant all on tables to anon, authenticated, service_role`;
        await tx.unsafe(statements[0]);
        await tx`alter default privileges in schema public revoke all on tables from public`;
        if (supabaseShaped)
          await tx`alter default privileges in schema public revoke all on tables from anon, authenticated, service_role`;
        const [witness] =
          await tx`select has_table_privilege('interdomestik_runtime_rls','public.membership_import_receipts','truncate') as granted`;
        assert.equal(witness.granted, true);
        await runSequentially(statements.slice(1), async statement => {
          await tx.unsafe(statement);
        });
        const gains =
          await tx`select rolname from pg_roles where (rolname in ('anon','authenticated','service_role') or rolname like 'interdomestik_k1_%')
        and (has_any_column_privilege(oid,'public.membership_import_receipts','SELECT,INSERT,UPDATE,REFERENCES')
          or has_table_privilege(oid,'public.membership_import_receipts','TRUNCATE,DELETE,TRIGGER,MAINTAIN'))`;
        assert.equal(gains.length, 0);
        const [runtime] =
          await tx`select has_table_privilege('interdomestik_runtime_rls','public.membership_import_receipts','truncate') as gained`;
        assert.equal(runtime.gained, false);
        throw rollback;
      }),
      error => error === rollback
    );
    const [after] =
      await owner`select to_regclass('public.membership_import_receipts') is null as rolled_back`;
    assert.equal(after.rolled_back, true);
  });
}
