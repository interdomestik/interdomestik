import { expect, it } from 'vitest';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { scratchServerMissing } from '../../../database/test/pg/scratch-database';
import { withRoleAuditFixture } from './__tests__/role-audit.pg-fixture';

// The roles panel lists a role that stands only on the account (listUserRolesCore) with a Remove
// button, so removing it has to work. It answers "Role revoke did not persist" today.
it.runIf(process.env.REQUIRE_RLS_INTEGRATION === '1')(
  'removes a role that stands on the account without a grant row',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withRoleAuditFixture(async ({ owner, revoke }) => {
      await owner`update public."user" set role = 'staff' where id = 'target-a'`;
      const authority = mintTestTenantAuthority('tenant-a', {
        userId: 'actor-a',
        role: 'tenant_admin',
      });
      const session = { user: { id: 'actor-a', role: 'tenant_admin', tenantId: 'tenant-a' } };
      const answer = await revoke({ session, authority, userId: 'target-a', role: 'staff' });
      const account = await owner`select role, branch_id from public."user" where id = 'target-a'`;
      const events = await owner`select action from public.audit_log where entity_id = 'target-a'`;
      expect({ answer, account: [...account], events: [...events] }).toEqual({
        answer: { success: true },
        account: [{ role: 'member', branch_id: null }],
        events: [{ action: 'user.role_revoked' }],
      });
    });
  }
);
