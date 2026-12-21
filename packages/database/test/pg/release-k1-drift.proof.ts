import assert from 'node:assert/strict';
import { k1Anchor } from '../../src/release-k1-pins';
import { runSequentially } from '../in-order';
import { ids } from '../k1-role-writer.fixture';
import type { Fixture } from './release-foreign-owner.fixture';
import { assertLedger, assertRefusal } from './release-migration-fixture';

const divergent = 'K1_EXPAND_SCHEMA_DIVERGENT';

export async function provePredecessorBinding(fixture: Fixture) {
  await fixture.withOwner(async owner => {
    await owner`CREATE TABLE public.pilot_role_binding (
      legacy_role_writers_closed boolean, tenant_id text, branch_id text)`;
    try {
      assert.equal((await fixture.expand()).finalCount, k1Anchor.idx);
      await owner`INSERT INTO public.pilot_role_binding VALUES (true, ${ids.pilot}, ${ids.branch})`;
      assertRefusal(await fixture.run('expand'), 'K1_BINDING_MISMATCH');
      await assertLedger(owner, fixture.journal, k1Anchor.idx);
    } finally {
      await owner`DROP TABLE public.pilot_role_binding`;
    }
  });
}

export async function proveInheritedBinding(fixture: Fixture) {
  await fixture.withOwner(async owner => {
    await owner`CREATE TABLE public.binding_child () INHERITS (public.pilot_role_binding)`;
    try {
      await owner`INSERT INTO public.binding_child VALUES (true, ${ids.pilot}, ${ids.branch})`;
      const [counts] = await owner`
        SELECT (SELECT count(*)::int FROM ONLY public.pilot_role_binding) AS direct,
          (SELECT count(*)::int FROM public.pilot_role_binding) AS inherited`;
      assert.deepEqual(counts, { direct: 0, inherited: 1 });
      assertRefusal(await fixture.run('expand'), divergent);
    } finally {
      await owner`DROP TABLE public.binding_child`;
    }
  });
}

export async function proveTenantPolicy(fixture: Fixture) {
  await fixture.withOwner(async owner => {
    await owner`CREATE POLICY hide_pilot_tenant ON public.tenants AS RESTRICTIVE
      FOR SELECT TO interdomestik_k1_role_owner USING (false)`;
    try {
      assertRefusal(await fixture.run('expand'), divergent);
    } finally {
      await owner`DROP POLICY hide_pilot_tenant ON public.tenants`;
    }
  });
}

export async function provePolicyLiteral(fixture: Fixture) {
  await fixture.withOwner(async owner => {
    const read = async () => {
      const [row] = await owner<{ expression: string }[]>`
        SELECT pg_catalog.pg_get_expr(polqual, polrelid) AS expression
        FROM pg_catalog.pg_policy WHERE polrelid = 'public.membership_import_lists'::regclass
          AND polname = 'membership_import_lists_select'`;
      return row.expression;
    };
    const alter = (expression: string) =>
      owner.unsafe(
        `ALTER POLICY membership_import_lists_select ON public.membership_import_lists USING (${expression})`
      );
    const original = await read();
    const changed = original.replace("'staff'", "'public.staff'");
    assert.notEqual(changed, original);
    await alter(changed);
    try {
      assert.equal(await read(), changed);
      assertRefusal(await fixture.run('expand'), divergent);
    } finally {
      await alter(original);
    }
    assert.equal(await read(), original);
  });
  assert.equal((await fixture.expand()).finalCount, fixture.journal.entries.length);
}

export async function proveWrongPolicyAudience(fixture: Fixture) {
  await fixture.withOwner(async owner => {
    // Both 0036 policies in the digest must change together to reproduce the stock pin.
    await owner.begin(async tx => {
      await tx`ALTER POLICY "No public access" ON public."session" TO PUBLIC`;
      await tx`ALTER POLICY "No public access" ON public.tenants TO PUBLIC`;
    });
    try {
      assertRefusal(await fixture.run('expand'), divergent);
    } finally {
      await owner.begin(async tx => {
        await tx`ALTER POLICY "No public access" ON public."session" TO anon, authenticated`;
        await tx`ALTER POLICY "No public access" ON public.tenants TO anon, authenticated`;
      });
    }
  });
  assert.equal((await fixture.expand()).finalCount, fixture.journal.entries.length);
}

export async function proveProtectedChildren(fixture: Fixture) {
  const tables = ['pilot_role_delegations', 'pilot_role_receipts', 'pilot_role_roster_approvals'];
  await fixture.withOwner(owner =>
    runSequentially(tables, async table => {
      await owner`CREATE TABLE public.empty_child () INHERITS (public.${owner(table)})`;
      try {
        assertRefusal(await fixture.run('expand'), divergent);
      } finally {
        await owner`DROP TABLE public.empty_child`;
      }
    })
  );
}

// Direct writes are already refused by the armed guard. Model extra visible rows
// with scratch descendants of the topology tables, leaving every trigger enabled.
export async function proveSecondBranch(fixture: Fixture) {
  await fixture.withOwner(async owner => {
    const insert = (
      table: string
    ) => owner`INSERT INTO public.${owner(table)} (id, tenant_id, name, slug)
      VALUES (${ids.foreignBranch}, ${ids.pilot}, 'Second', 'k1-second')`;
    await assert.rejects(insert('branches'), { code: 'PK101' });
    await owner`CREATE TABLE public.second_branch () INHERITS (public.branches)`;
    try {
      await insert('second_branch');
      const [row] = await owner`SELECT count(*)::int AS active FROM public.branches
        WHERE tenant_id = ${ids.pilot} AND is_active`;
      assert.equal(row.active, 2);
      assertRefusal(await fixture.run('expand'), 'K1_BINDING_MISMATCH');
    } finally {
      await owner`DROP TABLE public.second_branch`;
    }
  });
}

export async function proveOptIn(fixture: Fixture) {
  await fixture.withOwner(async owner => {
    const insert = (
      table: string
    ) => owner`INSERT INTO public.${owner(table)} (id, tenant_id, category, key, value)
      VALUES ('k1-opt-in', ${ids.pilot}, 'branches', 'multi_branch', '{"enabled":true}')`;
    await assert.rejects(insert('tenant_settings'), { code: 'PK101' });
    await owner`CREATE TABLE public.branch_opt_in () INHERITS (public.tenant_settings)`;
    try {
      await insert('branch_opt_in');
      const [row] = await owner`SELECT value FROM public.tenant_settings
        WHERE tenant_id = ${ids.pilot} AND category = 'branches' AND key = 'multi_branch'`;
      assert.deepEqual(row.value, { enabled: true });
      assertRefusal(await fixture.run('expand'), 'K1_BINDING_MISMATCH');
    } finally {
      await owner`DROP TABLE public.branch_opt_in`;
    }
  });
}
