import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { h } from './AdminUserDetailV2Page.mocks.setup';
import { AdminUserDetailV2Page } from './AdminUserDetailV2Page';

async function backHrefFor(searchParams: Record<string, string | string[] | undefined>) {
  render(
    await AdminUserDetailV2Page({
      id: 'member-1',
      locale: 'en',
      searchParams,
      authority: mintTestTenantAuthority('tenant-1'),
      actorRole: 'tenant_admin',
      actorBranchId: null,
      tenantClassificationOptions: [],
    })
  );
  return screen.getByRole('link', { name: 'actions.back' }).getAttribute('href');
}

// 1a n40: the user profile returns to the same filtered users list it was opened from.
describe('AdminUserDetailV2Page back link', () => {
  beforeEach(() => {
    h.card.mockReturnValue(null);
    h.load.mockResolvedValue({
      kind: 'ok',
      member: { id: 'member-1', role: 'agent' },
      membership: { source: 'none' },
      counts: {},
      recentClaims: [],
    });
  });

  it('keeps the list query, so the agents list stays selected', async () => {
    expect(await backHrefFor({ role: 'agent', tenantId: 'tenant_ks' })).toBe(
      '/admin/users?role=agent&tenantId=tenant_ks'
    );
  });

  it('returns to the plain users list without a query', async () => {
    expect(await backHrefFor({})).toBe('/admin/users');
  });
});
