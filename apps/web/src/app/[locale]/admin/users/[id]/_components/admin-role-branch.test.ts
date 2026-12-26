import de from '@/messages/de/admin-users.json';
import en from '@/messages/en/admin-users.json';
import mk from '@/messages/mk/admin-users.json';
import sq from '@/messages/sq/admin-users.json';
import sr from '@/messages/sr/admin-users.json';
import { describe, expect, it } from 'vitest';
import { formatBranchName, roleBranchLabel } from './admin-role-branch';

describe('branch labels', () => {
  it.each(Object.entries({ de, en, mk, sq, sr }))(
    'never read like the tenant-wide label (%s)',
    (_locale, messages) => {
      const tenantWide = messages.admin.users_page.roles_panel.tenant_wide;
      expect(tenantWide).not.toMatch(/\)\s*$/);

      for (const name of [tenantWide, `${tenantWide} (A)`, `${tenantWide} ()`]) {
        for (const code of [null, '', 'A']) {
          const branch = { id: tenantWide, name, code };
          for (const label of [
            formatBranchName(branch),
            roleBranchLabel([branch], branch.id, tenantWide),
          ]) {
            expect(label).toMatch(/\([^()]+\)$/);
          }
        }
      }
      // A branch that is not loaded has only its id, which may be any text.
      expect(roleBranchLabel([], tenantWide, tenantWide)).toBe(`(${tenantWide.slice(-8)})`);
      expect(roleBranchLabel([], null, tenantWide)).toBe(tenantWide);
    }
  );
});
