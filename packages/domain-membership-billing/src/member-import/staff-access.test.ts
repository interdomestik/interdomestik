import { describe, expect, it, vi } from 'vitest';
import { fixtureSheet } from './fixture.server';
import {
  authorityOf,
  context,
  DIRECT,
  entity,
  fixture,
  installPortalEnvironment,
  live,
  staff,
  tenant,
} from './portal-unit.test-support';
import { openStaffImportPortal } from './staff.server';

const mocks = vi.hoisted(() => ({ evaluateUpload: vi.fn(), readStaffImports: vi.fn() }));
vi.mock('./portal-reads.server', () => ({ evaluateUpload: mocks.evaluateUpload }));
vi.mock('./staff-lists.server', () => ({ readStaffImports: mocks.readStaffImports }));

installPortalEnvironment();

describe('staff portal admission', () => {
  const bytes = fixtureSheet(fixture, DIRECT);
  const portal = (session?: string, authority = authorityOf()) =>
    openStaffImportPortal(context(session, authority))!;

  it.each([
    ['another role', () => portal('session-a', authorityOf(staff, 'tenant_admin'))],
    ['no live session identifier', () => portal(' ')],
  ])('refuses %s before any database read', async (_name, build) => {
    const input = { mode: 'new', entity, bytes, predecessor: null };
    expect(await build().preview(input)).toEqual({ ok: false, code: 'forbidden' });
    expect(await build().list({ page: 1 })).toEqual({ ok: false, code: 'forbidden' });
    expect(mocks.evaluateUpload).not.toHaveBeenCalled();
    expect(mocks.readStaffImports).not.toHaveBeenCalled();
  });

  it('refuses a dead session, an inactive tenant and an entity outside the fixture', async () => {
    const input = { mode: 'new', entity, bytes, predecessor: null };
    for (const fact of [
      null,
      { tenantId: tenant, tenantActive: false, sessionActive: true },
      { tenantId: tenant, tenantActive: true, sessionActive: false },
      { tenantId: 'tenant_mk', tenantActive: true, sessionActive: true },
    ]) {
      live.mockResolvedValue(fact);
      expect(await portal().preview(input)).toEqual({ ok: false, code: 'forbidden' });
    }
    expect(await portal().preview({ ...input, entity: 'other' })).toEqual({
      ok: false,
      code: 'forbidden',
    });
    expect(mocks.evaluateUpload).not.toHaveBeenCalled();
  });
});
