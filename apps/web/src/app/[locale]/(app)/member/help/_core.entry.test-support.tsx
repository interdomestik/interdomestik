import { render } from '@testing-library/react';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import React from 'react';
import { vi } from 'vitest';
import HelpPage from './_core.entry';

const mocks = vi.hoisted(() => {
  const selectChain = {
    from: vi.fn(),
    limit: vi.fn(),
    orderBy: vi.fn(),
    where: vi.fn(),
  };

  return {
    and: vi.fn((...conditions) => ({ conditions, op: 'and' })),
    createMemberSupportHandoff: vi.fn(),
    desc: vi.fn(column => ({ column, op: 'desc' })),
    eq: vi.fn((left, right) => ({ left, op: 'eq', right })),
    admit: vi.fn(),
    capture: vi.fn(),
    form: vi.fn(),
    receipt: vi.fn(),
    advisoryBanner: vi.fn(),
    publicResponseBanner: vi.fn(),
    redirect: vi.fn((href: string) => {
      throw new Error(`redirect:${href}`);
    }),
    select: vi.fn(() => selectChain),
    selectChain,
    searchParams: new URLSearchParams(),
    setRequestLocale: vi.fn(),
    useRouter: vi.fn(() => ({ push: vi.fn() })),
    withTenant: vi.fn((_tenantId, _column, condition) => ({ condition, scoped: true })),
  };
});
vi.mock('@/actions/support-handoffs/create', () => ({
  createMemberSupportHandoff: mocks.createMemberSupportHandoff,
}));
vi.mock('@/lib/privacy/require-member-acceptance', () => ({
  requireAdmittedMember: mocks.admit,
  requireMemberAcceptancePage: mocks.admit,
}));
vi.mock('@/components/privacy/member-acceptance-step', () => ({
  MemberAcceptanceStep: () => <div data-testid="acceptance-step-ready" />,
}));
export const helpAuthority = mintTestTenantAuthority('tenant-1');
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href?.toString()} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock('@interdomestik/database', () => {
  const db = {
    select: mocks.select,
  };
  return {
    and: mocks.and,
    claims: {
      claimNumber: 'claims.claim_number',
      createdAt: 'claims.created_at',
      id: 'claims.id',
      status: 'claims.status',
      tenantId: 'claims.tenant_id',
      title: 'claims.title',
      userId: 'claims.user_id',
    },
    db,
    withTenantContext: vi.fn(
      async (_context: unknown, callback: (tx: typeof db) => unknown) => await callback(db)
    ),
    desc: mocks.desc,
    eq: mocks.eq,
  };
});
vi.mock('@interdomestik/database/tenant-security', () => ({
  withTenant: mocks.withTenant,
}));
vi.mock('@/actions/support-handoffs/receipt', () => ({
  getMemberSupportHandoffOfDraft: vi.fn(),
}));
vi.mock('@interdomestik/domain-claims/support-handoffs/receipt', () => ({
  getMemberSupportHandoffReceipt: mocks.receipt,
}));
vi.mock('@sentry/nextjs', () => ({ captureException: mocks.capture }));
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (namespace: string) => (key: string) => `${namespace}.${key}`,
}));
vi.mock('./_support-handoff-form', async original => {
  const { MemberSupportHandoffForm } = await original<typeof import('./_support-handoff-form')>();
  return {
    MemberSupportHandoffForm: (props: React.ComponentProps<typeof MemberSupportHandoffForm>) => {
      mocks.form(props);
      return <MemberSupportHandoffForm {...props} />;
    },
  };
});
vi.mock('./_advisory-banner', () => ({
  AdvisoryBanner: (props: { selectedClaim: { id: string } | null }) => {
    mocks.advisoryBanner(props);
    return (
      <div
        data-selected-claim={props.selectedClaim?.id ?? ''}
        data-testid="mock-member-support-handoff-advisory"
      />
    );
  },
}));
vi.mock('./_public-response-banner', () => ({
  PublicResponseBanner: (props: {
    handoffId?: string | null;
    locale: string;
    selectedClaim: { id: string } | null;
  }) => {
    mocks.publicResponseBanner(props);
    return (
      <div
        data-handoff-id={props.handoffId ?? ''}
        data-selected-claim={props.selectedClaim?.id ?? ''}
        data-testid="mock-member-support-handoff-public-response"
      />
    );
  },
}));
vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(() => Promise.resolve((key: string) => key)),
  setRequestLocale: mocks.setRequestLocale,
}));
vi.mock('next/navigation', () => ({
  redirect: mocks.redirect,
  useRouter: mocks.useRouter,
}));
async function renderPage(searchParams: Record<string, string> = {}) {
  mocks.searchParams = new URLSearchParams(searchParams);
  const tree = await HelpPage({
    params: Promise.resolve({ locale: 'en' }),
    searchParams: Promise.resolve(searchParams),
  });
  render(tree);
}

export { mocks, renderPage };
