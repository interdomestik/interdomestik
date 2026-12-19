import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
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
vi.mock('@/i18n/routing', async () => {
  const { createElement } = await import('react');
  return {
    Link: ({ children, href, ...rest }: { children?: ReactNode; href: string }) =>
      createElement('a', { ...rest, href }, children),
  };
});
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

  it('links each document group to its owning case by the case id', async () => {
    admit('member');
    render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));

    const group = screen.getByTestId('member-documents-claim-claim-1');
    expect(within(group).getByText('Synthetic claim')).toBeInTheDocument();
    expect(within(group).getByRole('link', { name: 'viewClaim' })).toHaveAttribute(
      'href',
      '/member/claims/claim-1'
    );
    expect(screen.queryByTestId('member-documents-empty-state')).not.toBeInTheDocument();
  });

  it.each([
    { id: 'claim-1', href: '/member/claims/claim-1' },
    {
      id: 'synthetic/a?b#c%d e&f=ë',
      href: '/member/claims/synthetic%2Fa%3Fb%23c%25d%20e%26f%3D%C3%AB',
    },
  ])('links the $id document group to its case as one encoded segment', async ({ id, href }) => {
    mocks.query.mockReset();
    mocks.query
      .mockResolvedValueOnce([{ id, title: 'Synthetic claim' }])
      .mockResolvedValueOnce([{ id: 'document-1', claimId: id }]);
    admit('member');
    render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));

    const group = screen.getByTestId(`member-documents-claim-${id}`);
    const link = within(group).getByRole('link', { name: 'viewClaim' });
    expect(link).toHaveAttribute('href', href);
    const segment = link.getAttribute('href')?.slice('/member/claims/'.length) ?? '';
    expect(segment).not.toContain('/');
    expect(decodeURIComponent(segment)).toBe(id);
    expect(within(group).getAllByRole('link')).toHaveLength(1);
  });

  it.each(['..', '.', 'new'])(
    'offers no case link for a case id that cannot reach its own case page (%s)',
    async id => {
      mocks.query.mockReset();
      mocks.query
        .mockResolvedValueOnce([{ id, title: 'Synthetic claim' }])
        .mockResolvedValueOnce([{ id: 'document-1', claimId: id }]);
      admit('member');
      render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));

      const group = screen.getByTestId(`member-documents-claim-${id}`);
      expect(within(group).queryByRole('link', { name: 'viewClaim' })).toBeNull();
      expect(within(group).queryAllByRole('link')).toHaveLength(0);
    }
  );

  it('falls back to starting a case, with no case link, when the member owns no case', async () => {
    mocks.query.mockReset();
    mocks.query.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    admit('member');
    render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));

    expect(screen.getByTestId('member-documents-empty-state')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'createClaim' })).toHaveAttribute(
      'href',
      '/member/claims/new'
    );
    expect(screen.queryByRole('link', { name: 'viewClaim' })).not.toBeInTheDocument();
  });
});
