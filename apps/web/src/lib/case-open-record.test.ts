import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), refuse: vi.fn(), write: vi.fn() }));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.write }));
vi.mock('@/lib/safe-action.refusal', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/safe-action.refusal')>()),
  recordRefusal: mocks.refuse,
}));

import { recordCaseOpened, recordCaseOpenRefused } from './case-open-record';

const authority = mintTestTenantAuthority('tenant-a', { userId: 'staff-1', role: 'staff' });

describe('the record of an opened case', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.write.mockResolvedValue({ ok: true });
  });

  it('takes the person from the authority and stores no content', async () => {
    await recordCaseOpened(authority, { claimId: 'case-1', surface: 'admin' });
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith({
      authority,
      actorId: 'staff-1',
      actorRole: 'staff',
      action: 'case.opened',
      entityType: 'claim',
      entityId: 'case-1',
      metadata: { surface: 'admin' },
    });
  });

  it('throws without the database error when the row was not written', async () => {
    mocks.write.mockResolvedValue({ ok: false, error: new Error('secret parameter') });
    await expect(
      recordCaseOpened(authority, { claimId: 'case-1', surface: 'staff' })
    ).rejects.toThrow(/^The case opening could not be recorded$/u);
  });

  it('refuses an authority without a person', async () => {
    const nobody = mintTestTenantAuthority('tenant-a');
    await expect(recordCaseOpened(nobody, { claimId: 'case-1', surface: 'staff' })).rejects.toThrow(
      'needs a person'
    );
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it.each([
    ['case-1', 'case-1'],
    ['free text', 'unknown'],
  ])('records a refused opening of %j under the session', async (claimId, id) => {
    mocks.authorize.mockResolvedValue({
      authority,
      session: { user: { id: 'staff-1', role: 'staff' } },
    });
    await recordCaseOpenRefused(claimId);
    expect(mocks.refuse).toHaveBeenCalledExactlyOnceWith(
      { operation: 'case.open', basis: 'role', code: 'NOT_FOUND', subject: { type: 'claim', id } },
      { authority, actorId: 'staff-1', actorRole: 'staff' }
    );
  });

  it('writes nothing without a signed-in person or a tenant, and hides no other error', async () => {
    mocks.authorize.mockResolvedValueOnce(null);
    await recordCaseOpenRefused('case-1');
    mocks.authorize.mockRejectedValueOnce(
      Object.assign(new Error('none'), { name: 'MissingTenantError' })
    );
    await recordCaseOpenRefused('case-1');
    expect(mocks.refuse).not.toHaveBeenCalled();
    mocks.authorize.mockRejectedValueOnce(new Error('database down'));
    await expect(recordCaseOpenRefused('case-1')).rejects.toThrow('database down');
  });
});
