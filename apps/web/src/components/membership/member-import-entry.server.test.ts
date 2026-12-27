import { ROLES } from '@interdomestik/shared-auth';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ release: vi.fn(), runtime: vi.fn() }));
vi.mock('@/lib/runtime-environment', () => ({ releaseClass: mocks.release }));
vi.mock('@/actions/member-import/synthetic-context.server', () => ({
  isSyntheticImportRuntime: mocks.runtime,
}));

import { hasMemberImportEntry } from './member-import-entry.server';

beforeEach(() => {
  mocks.release.mockReturnValue('local-e2e');
  mocks.runtime.mockReturnValue(true);
});

it('links only the admitted role, and only in the synthetic runtime', async () => {
  expect(await hasMemberImportEntry('staff', ROLES.staff)).toBe(true);
  for (const role of ['tenant_admin', 'branch_manager', 'admin', null, undefined])
    expect(await hasMemberImportEntry(role, ROLES.staff)).toBe(false);
  mocks.runtime.mockReturnValue(false);
  expect(await hasMemberImportEntry('staff', ROLES.staff)).toBe(false);
});

it.each(['production', 'staging', 'development'])(
  'links nothing in %s and does not ask for the portal there',
  async release => {
    mocks.runtime.mockClear();
    mocks.release.mockReturnValue(release);
    expect(await hasMemberImportEntry('tenant_admin', ROLES.tenant_admin)).toBe(false);
    expect(mocks.runtime).not.toHaveBeenCalled();
  }
);
