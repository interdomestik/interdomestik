import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DocumentsPage from './_core.entry';

const mocks = vi.hoisted(() => ({
  admit: vi.fn(),
  query: vi.fn(),
  select: vi.fn(),
  pending: vi.fn(),
  membership: vi.fn(),
  capture: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('Not found');
  }),
}));

vi.mock('@/lib/privacy/require-member-acceptance', () => ({ requireAdmittedMember: mocks.admit }));
vi.mock('@/components/privacy/member-acceptance-step', () => ({
  MemberAcceptanceStep: () => null,
}));
vi.mock('@/features/member/claims/components/member-evidence-download-button', () => ({
  MemberEvidenceDownloadButton: () => null,
}));
vi.mock('@interdomestik/domain-claims', () => ({
  getMemberPendingInformationRequest: mocks.pending,
}));
vi.mock('@sentry/nextjs', () => ({ captureException: mocks.capture }));
vi.mock('next-intl', () => ({
  useLocale: () => 'sq',
  useTranslations: (namespace: string) => (key: string) => `${namespace}.${key}`,
}));
vi.mock('@/i18n/routing', async () => {
  const { createElement } = await import('react');
  return {
    getPathname: ({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`,
    Link: ({ children, href, ...rest }: { children?: ReactNode; href: string }) =>
      createElement('a', { ...rest, href, 'data-router-link': 'true' }, children),
  };
});
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: (namespace: string) => Promise.resolve((key: string) => `${namespace}.${key}`),
}));
vi.mock('next/navigation', () => ({
  notFound: mocks.notFound,
  usePathname: () => '/sq/member/documents',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../claims/new-case-entry.server', () => ({
  resolveMemberNewCaseEntry: mocks.membership,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (
    _authority: unknown,
    run: (tx: { select: typeof mocks.select }) => unknown
  ) => run({ select: mocks.select }),
}));

const document = (overrides = {}) => ({
  id: 'document-1',
  name: 'estimate.pdf',
  claimId: 'claim-1',
  createdAt: new Date('2026-12-22T23:30:00.000Z'),
  uploadedBy: 'owner',
  ...overrides,
});
const caseLinks = (group: HTMLElement) =>
  within(group)
    .queryAllByRole('link')
    .filter(link => link.getAttribute('href')?.startsWith('/member/'));

function admit(role: 'member' | 'agent' | 'staff' | 'admin') {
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
    mocks.pending.mockResolvedValue(null);
    const chain = {
      from: () => chain,
      innerJoin: () => chain,
      where: () => chain,
      orderBy: mocks.query,
    };
    mocks.select.mockReturnValue(chain);
    mocks.query
      .mockResolvedValueOnce([{ id: 'claim-1', title: 'Synthetic claim' }])
      .mockResolvedValueOnce([document()]);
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

  it.each(['staff', 'admin'] as const)('refuses %s before any query', async role => {
    admit(role);
    const params = Promise.resolve({ locale: 'sq' });
    await expect(DocumentsPage({ params })).rejects.toThrow('Not found');
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it('links each document group to its owning case by the case id', async () => {
    admit('member');
    render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));

    const group = screen.getByTestId('member-documents-claim-claim-1');
    expect(within(group).getByText('Synthetic claim')).toBeInTheDocument();
    expect(
      within(group).getByRole('link', { name: 'claims.memberCase.documents.openCase' })
    ).toHaveAttribute('href', '/member/claims/claim-1');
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
      .mockResolvedValueOnce([document({ claimId: id })]);
    admit('member');
    render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));

    const group = screen.getByTestId(`member-documents-claim-${id}`);
    const link = within(group).getByRole('link', { name: 'claims.memberCase.documents.openCase' });
    expect(link).toHaveAttribute('href', href);
    const segment = link.getAttribute('href')?.slice('/member/claims/'.length) ?? '';
    expect(segment).not.toContain('/');
    expect(decodeURIComponent(segment)).toBe(id);
    expect(caseLinks(group)).toHaveLength(1);
  });

  it.each(['..', '.', 'new'])(
    'offers no case link for a case id that cannot reach its own case page (%s)',
    async id => {
      mocks.query.mockReset();
      mocks.query
        .mockResolvedValueOnce([{ id, title: 'Synthetic claim' }])
        .mockResolvedValueOnce([document({ claimId: id })]);
      admit('member');
      render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));

      const group = screen.getByTestId(`member-documents-claim-${id}`);
      expect(
        within(group).queryByRole('link', { name: 'claims.memberCase.documents.openCase' })
      ).toBeNull();
      expect(caseLinks(group)).toHaveLength(0);
    }
  );

  it('points to My Cases without another membership lookup when the member owns no case', async () => {
    mocks.query.mockReset();
    mocks.query.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    mocks.membership.mockRejectedValueOnce(new Error('membership unavailable'));
    admit('member');
    render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));

    expect(screen.getByTestId('member-documents-empty-state')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'dashboard.portal.home.my_cases' })).toHaveAttribute(
      'href',
      '/member/claims'
    );
    expect(mocks.membership).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('link', { name: 'claims.memberCase.documents.openCase' })
    ).not.toBeInTheDocument();
  });

  it('shows a stored date and "received" only for what the member sent', async () => {
    mocks.query.mockReset();
    mocks.query
      .mockResolvedValueOnce([{ id: 'claim-1', title: 'Synthetic claim' }])
      .mockResolvedValueOnce([
        document(),
        document({ id: 'document-2', name: 'office.pdf', uploadedBy: 'staff', createdAt: null }),
      ]);
    admit('member');
    render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));

    const [own, office] = screen.getAllByTestId('member-document-row');
    // 23:30 UTC on 22 December is already 23 December in Skopje.
    expect(own).toHaveTextContent('23.12.2026');
    expect(within(own).getByText('claims.memberCase.documents.received')).toBeInTheDocument();
    expect(office.querySelector('time')).toBeNull();
    expect(within(office).queryByText('claims.memberCase.documents.received')).toBeNull();
  });

  it('leads with the open request of the office and ties the upload of its case to it', async () => {
    mocks.pending.mockResolvedValue({
      claimId: 'claim-1',
      requestId: 'request-1',
      requestedInformation: 'Repair estimate',
      explanationForMember: 'For the comparison',
      dueAt: '2096-12-29T11:00:00.000Z',
      waitingClaimIds: ['claim-1'],
    });
    admit('member');
    render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));

    const turn = screen.getByTestId('member-documents-turn');
    expect(turn).toHaveTextContent('Repair estimate');
    expect(turn.querySelector('time')).toHaveAttribute('datetime', '2096-12-29T11:00:00.000Z');
    const next = screen.getByTestId('member-documents-turn-upload');
    const pageLinks = screen
      .getAllByRole('link')
      .filter(link => link.getAttribute('target') !== '_blank');
    expect(pageLinks.filter(link => !link.hasAttribute('data-router-link'))).toEqual([next]);
    expect(next).toHaveAttribute(
      'href',
      '/sq/member/claims/claim-1/upload?request=request-1&step=next'
    );
    expect(mocks.pending).toHaveBeenCalledOnce();
  });

  it('shows retry without an intake invitation when no case is known and the request read fails', async () => {
    mocks.query.mockReset().mockResolvedValue([]);
    mocks.pending.mockRejectedValueOnce(new Error('requests unavailable'));
    admit('member');
    render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));
    expect(screen.getByTestId('member-documents-turn-unread')).toBeVisible();
    expect(screen.queryByTestId('member-documents-empty-state')).not.toBeInTheDocument();
    expect(mocks.membership).not.toHaveBeenCalled();
  });

  it('keeps the documents and says so when the requests cannot be read', async () => {
    const failure = new Error('database unavailable');
    mocks.pending.mockRejectedValue(failure);
    admit('member');
    render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));

    expect(screen.getByTestId('member-documents-turn-unread')).toHaveTextContent(
      'claims.memberCase.request.unread'
    );
    expect(screen.queryByTestId('member-documents-nothing-asked')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('member-document-row')).toHaveLength(1);
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(failure);
  });
  it('keeps a proven request and its link when only the document read fails', async () => {
    mocks.query.mockReset().mockRejectedValueOnce(new Error('files unavailable'));
    mocks.pending.mockResolvedValue({
      claimId: 'claim-1',
      requestId: 'request-1',
      requestedInformation: 'Repair estimate',
      explanationForMember: 'For comparison',
      dueAt: '2096-12-29T11:00:00.000Z',
    });
    admit('member');
    render(await DocumentsPage({ params: Promise.resolve({ locale: 'sq' }) }));
    expect(screen.getByTestId('member-documents-turn')).toHaveTextContent('Repair estimate');
    expect(screen.getByTestId('member-documents-turn-upload')).toHaveAttribute(
      'href',
      '/sq/member/claims/claim-1/upload?request=request-1&step=next'
    );
    expect(screen.getByTestId('member-documents-read-failed')).toBeVisible();
    expect(screen.queryByTestId('member-documents-empty-state')).not.toBeInTheDocument();
  });
});
