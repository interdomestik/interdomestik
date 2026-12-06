import { expect, it } from 'vitest';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { scratchServerMissing } from '../../../database/test/pg16/scratch-database';
import { withRoleAuditFixture } from './__tests__/role-audit.pg-fixture';

it.runIf(process.env.REQUIRE_RLS_INTEGRATION === '1')(
  'role writes and authoritative audit rows commit together and both roll back on PostgreSQL audit refusal',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withRoleAuditFixture(async ({ owner, runtimeRole, grant, revoke }) => {
      const session = { user: { id: 'actor-a', role: 'tenant_admin', tenantId: 'tenant-a' } };
      const authority = mintTestTenantAuthority('tenant-a', {
        userId: 'actor-a',
        role: 'tenant_admin',
      });
      const input = { session, authority, userId: 'target-a', role: ' staff ' };
      const rows = () => owner`select role,branch_id from public."user" where id='target-a'`;
      const grants = () =>
        owner`select role,branch_id from public.user_roles where user_id='target-a'`;
      const events = () =>
        owner`select tenant_id,actor_id,actor_role,action,entity_type,entity_id,metadata from public.audit_log order by created_at,id`;

      await expect(grant(input)).resolves.toEqual({ success: true });
      expect(await rows()).toEqual([{ role: 'staff', branch_id: null }]);
      expect(await grants()).toEqual([{ role: 'staff', branch_id: null }]);
      expect(await events()).toEqual([
        {
          tenant_id: 'tenant-a',
          actor_id: 'actor-a',
          actor_role: 'tenant_admin',
          action: 'user.role_granted',
          entity_type: 'user',
          entity_id: 'target-a',
          metadata: { role: 'staff', branchId: null },
        },
      ]);

      // The success event is inserted under the real restricted role and tenant transaction.
      await owner.unsafe(`create function public.require_role_auditor() returns trigger language plpgsql as $$
        begin
          if current_user <> '${runtimeRole}' then raise exception 'wrong audit connection role'; end if;
          if current_setting('app.current_tenant_id',true) <> new.tenant_id then raise exception 'wrong audit tenant'; end if;
          return new;
        end $$;
        create trigger require_role_auditor before insert on public.audit_log
          for each row execute function public.require_role_auditor();`);
      await expect(revoke({ ...input, role: 'staff' })).resolves.toEqual({ success: true });
      expect(await rows()).toEqual([{ role: 'member', branch_id: null }]);
      expect(await grants()).toEqual([]);
      expect((await events()).map(row => row.action)).toEqual([
        'user.role_granted',
        'user.role_revoked',
      ]);

      const before = await events();
      await expect(grant({ ...input, userId: 'target-b' })).resolves.toEqual({
        error: 'Role cannot be granted',
      });
      await expect(grant({ ...input, role: 'super_admin' })).resolves.toEqual({
        error: 'Role cannot be granted',
      });
      await expect(revoke({ ...input, role: 'staff' })).resolves.toEqual({
        error: 'Role revoke did not persist',
      });
      expect(await events()).toEqual(before);
      expect(await owner`select role from public."user" where id='target-b'`).toEqual([
        { role: 'member' },
      ]);

      // The database refuses the audit insert after the real role DML has run.
      await owner`alter table public.audit_log add constraint reject_test_audit check (false) not valid`;
      await expect(grant(input)).rejects.toMatchObject({
        cause: { code: '23514', constraint_name: 'reject_test_audit' },
      });
      expect(await rows()).toEqual([{ role: 'member', branch_id: null }]);
      expect(await grants()).toEqual([]);
      expect(await events()).toEqual(before);
      await owner`alter table public.audit_log drop constraint reject_test_audit`;

      await expect(grant(input)).resolves.toEqual({ success: true });
      const granted = await events();
      await owner`alter table public.audit_log add constraint reject_test_audit check (false) not valid`;
      await expect(revoke({ ...input, role: 'staff' })).rejects.toMatchObject({
        cause: { code: '23514', constraint_name: 'reject_test_audit' },
      });
      expect(await rows()).toEqual([{ role: 'staff', branch_id: null }]);
      expect(await grants()).toEqual([{ role: 'staff', branch_id: null }]);
      expect(await events()).toEqual(granted);
    });
  },
  45_000
);
