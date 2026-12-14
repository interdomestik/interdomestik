import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DocumentsPage from './_core.entry';

const mocks = vi.hoisted(() => ({
  admit: vi.fn(),
  query: vi.fn(),
  select: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('Not found');
  }),
}));

vi.mock('@/lib/privacy/require-member-acceptance', () => ({ requireAdmittedMember: mocks.admit }));
vi.mock('@/components/privacy/member-acceptance-step', () => ({
  MemberAcceptanceStep: () => null,
}));
vi.mock('@/components/documents/document-list', () => ({ DocumentList: () => null }));
vi.mock('@/features/member/claims/components/ClaimEvidenceUploadDialog', () => ({
  ClaimEvidenceUploadDialog: () => null,
}));
vi.mock('@/i18n/routing', () => ({ Link: () => null }));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (
    _authority: unknown,
    run: (tx: { select: typeof mocks.select }) => unknown
  ) => run({ select: mocks.select }),
}));

function admit(role: 'member' | 'agent') {
  const user = { id: 'owner', role, tenantId: 'tenant-1' };
  mocks.admit.mockResolvedValueOnce({
    ok: true,
    authorized: {
      authority: mintTestTenantAuthority(user.tenantId, {
        purpose: 'session',
        userId: user.id,
        role,
      }),
      session: { user },
    },
  });
}

describe('member documents page inventory', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const chain = {
      from: () => chain,
      leftJoin: () => chain,
      where: () => chain,
      orderBy: mocks.query,
    };
    mocks.select.mockReturnValue(chain);
    mocks.query
      .mockResolvedValueOnce([{ id: 'claim-1', title: 'Synthetic claim' }])
      .mockResolvedValueOnce([{ id: 'document-1', claimId: 'claim-1' }]);
  });

  it('refuses an agent directly at the page before the claim or document query', async () => {
    const params = Promise.resolve({ locale: 'sq' });
    admit('agent');
    await expect(DocumentsPage({ params })).rejects.toThrow('Not found');
    expect(mocks.notFound).toHaveBeenCalledOnce();
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();

    admit('member');
    await expect(DocumentsPage({ params })).resolves.toMatchObject({
      props: { 'data-testid': 'member-documents-page-ready' },
    });
    expect(mocks.select).toHaveBeenCalledTimes(2);
    expect(mocks.query).toHaveBeenCalledTimes(2);
  });
});
