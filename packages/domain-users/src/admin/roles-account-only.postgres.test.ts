import { expect, it } from 'vitest';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { scratchServerMissing } from '../../../database/test/pg/scratch-database';
import { type RoleAuditFixture, withRoleAuditFixture } from './__tests__/role-audit.pg-fixture';

// The roles panel lists a role that stands only on the account (listUserRolesCore) with a Remove
// button, so removing it has to work like the removal of a role with an assignment row.
type Grant = readonly [role: string, branchId: string | null];
type Request = { role: string; branchId?: string; userId?: string };

const MISSING = { error: 'Role revoke did not persist' };
const DENIED = { error: 'Role cannot be revoked' };
const CONFLICT = {
  error: 'Role grants must stay in the user branch',
  code: 'BRANCH_MEMBERSHIP_CONFLICT',
};

function scenario({ owner, revoke }: RoleAuditFixture) {
  return {
    async person(account: Grant, rows: readonly Grant[] = []) {
      await owner`delete from public.audit_log`;
      await owner`delete from public.user_roles`;
      await owner`update public."user" set role = ${account[0]}, branch_id = ${account[1]}
        where id = 'target-a'`;
      for (const [index, [role, branchId]] of rows.entries()) {
        await owner`insert into public.user_roles (id, tenant_id, user_id, role, branch_id)
          values (${`row-${index}`}, 'tenant-a', 'target-a', ${role}, ${branchId})`;
      }
    },
    remove(request: Request, actorRole = 'tenant_admin', actorBranch: string | null = null) {
      const actor = { id: 'actor-a', role: actorRole };
      return revoke({
        session: { user: { ...actor, tenantId: 'tenant-a', branchId: actorBranch } },
        authority: mintTestTenantAuthority('tenant-a', { userId: actor.id, role: actor.role }),
        userId: 'target-a',
        ...request,
      });
    },
    async state() {
      const accounts = await owner`select role, branch_id from public."user" where id = 'target-a'`;
      const rows = await owner`select role, branch_id from public.user_roles order by id`;
      const events = await owner`select tenant_id, actor_id, actor_role, action, entity_id, metadata
        from public.audit_log`;
      return {
        account: [accounts[0].role, accounts[0].branch_id],
        rows: rows.map(row => [row.role, row.branch_id]),
        events: [...events],
      };
    },
  };
}

const removed = (role: string, branchId: string | null) => ({
  tenant_id: 'tenant-a',
  actor_id: 'actor-a',
  actor_role: 'tenant_admin',
  action: 'user.role_revoked',
  entity_id: 'target-a',
  metadata: { role, branchId },
});

async function removesAccountRole(fixture: RoleAuditFixture) {
  const { person, remove, state } = scenario(fixture);

  await person(['staff', null]);
  expect(await remove({ role: 'staff' })).toEqual({ success: true });
  expect(await state()).toEqual({
    account: ['member', null],
    rows: [],
    events: [removed('staff', null)],
  });

  await person(['agent', 'branch-a']);
  expect(await remove({ role: 'agent', branchId: 'branch-a' })).toEqual({ success: true });
  expect(await state()).toEqual({
    account: ['member', null],
    rows: [],
    events: [removed('agent', 'branch-a')],
  });

  // Another role in a row becomes the account role, as after the removal of an assignment row.
  await person(['agent', 'branch-a'], [['branch_manager', 'branch-a']]);
  expect(await remove({ role: 'agent', branchId: 'branch-a' })).toEqual({ success: true });
  expect(await state()).toEqual({
    account: ['branch_manager', 'branch-a'],
    rows: [['branch_manager', 'branch-a']],
    events: [removed('agent', 'branch-a')],
  });

  // Same role, different branches: only the named one ends, the row stays listed and removable.
  await person(['staff', 'branch-a'], [['staff', null]]);
  expect(await remove({ role: 'staff', branchId: 'branch-a' })).toEqual({ success: true });
  expect((await state()).rows).toEqual([['staff', null]]);
  expect(await remove({ role: 'staff' })).toEqual({ success: true });
  expect(await state()).toMatchObject({ account: ['member', null], rows: [] });
}

async function refusesEveryOtherRemoval(fixture: RoleAuditFixture) {
  const { owner } = fixture;
  const { person, remove, state } = scenario(fixture);
  const refused = async (
    account: Grant,
    rows: readonly Grant[],
    request: Request,
    answer: object
  ) => {
    await person(account, rows);
    const before = await state();
    expect(await remove(request)).toEqual(answer);
    expect(await state()).toEqual(before);
  };

  // Neither on the account nor in a row, or not in exactly that branch.
  await refused(['staff', null], [], { role: 'promoter' }, MISSING);
  await refused(['staff', null], [], { role: 'staff', branchId: 'branch-a' }, MISSING);
  await refused(['agent', 'branch-a'], [], { role: 'agent' }, MISSING);
  await refused(['agent', 'branch-a'], [], { role: 'agent', branchId: 'branch-b' }, MISSING);
  await refused(['member', null], [], { role: 'staff' }, MISSING);
  await refused(['member', null], [], { role: 'member' }, MISSING);
  await refused(['member', 'branch-a'], [], { role: 'member', branchId: 'branch-a' }, MISSING);

  // A row in another branch keeps the whole removal closed.
  const elsewhere: Grant[] = [['branch_manager', 'branch-b']];
  const inBranch = { role: 'agent', branchId: 'branch-a' };
  await refused(['agent', 'branch-a'], elsewhere, inBranch, CONFLICT);
  await refused(['agent', 'branch-a'], [['agent', 'branch-b']], inBranch, CONFLICT);

  // Platform roles stay out of reach of a tenant administrator.
  await refused(['super_admin', null], [], { role: 'super_admin' }, DENIED);
  await refused(['staff', null], [['auditor', null]], { role: 'staff' }, DENIED);

  // Another tenant's account is not visible under row security.
  await owner`update public."user" set role = 'staff' where id = 'target-b'`;
  await refused(['staff', null], [], { role: 'staff', userId: 'target-b' }, DENIED);
  expect(await owner`select role from public."user" where id = 'target-b'`).toEqual([
    { role: 'staff' },
  ]);

  // A branch manager and every other role without the permission, inside or outside the branch.
  await person(['agent', 'branch-a']);
  const before = await state();
  for (const actorRole of ['branch_manager', 'staff', 'agent', 'member']) {
    for (const actorBranch of ['branch-a', 'branch-b']) {
      await expect(remove(inBranch, actorRole, actorBranch)).rejects.toThrow(
        'Permission denied: roles.manage'
      );
    }
  }
  expect(await state()).toEqual(before);
}

async function decidesOnLockedAccount(fixture: RoleAuditFixture) {
  const { owner } = fixture;
  const { person, remove, state } = scenario(fixture);

  await person(['staff', null]);
  const answers = await Promise.all([remove({ role: 'staff' }), remove({ role: 'staff' })]);
  expect(answers).toEqual(expect.arrayContaining([{ success: true }, MISSING]));
  expect((await state()).events).toEqual([removed('staff', null)]);

  // The first removal holds the row; the second waits for it and then reads the changed account.
  await person(['staff', null]);
  let waiting: ReturnType<typeof remove> | undefined;
  await owner.begin(async first => {
    await first`update public."user" set role = 'member' where id = 'target-a'`;
    waiting = remove({ role: 'staff' });
    await expect
      .poll(
        async () => {
          // Outside the open transaction, which would keep its first activity snapshot.
          const blocked = await owner`select 1 from pg_stat_activity
            where datname = current_database() and wait_event_type = 'Lock'`;
          return blocked.length;
        },
        { timeout: 10_000 }
      )
      .toBe(1);
  });
  expect(await waiting).toEqual(MISSING);
  expect(await state()).toEqual({ account: ['member', null], rows: [], events: [] });
}

// One case: the fixture loads the role writers once for its single database.
it.runIf(process.env.REQUIRE_RLS_INTEGRATION === '1')(
  'removes a role that stands on the account without a grant row, and nothing else',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withRoleAuditFixture(async fixture => {
      await removesAccountRole(fixture);
      await refusesEveryOtherRemoval(fixture);
      await decidesOnLockedAccount(fixture);
    });
  },
  45_000
);
