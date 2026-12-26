import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { render, screen } from '@testing-library/react';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getNamespacedTranslation } from '@/test/coverage-matrix-test-utils';

const hoisted = vi.hoisted(() => ({
  getSessionSafeMock: vi.fn(() =>
    Promise.resolve({
      user: {
        id: 'member-1',
        name: 'Test Member',
        tenantId: 'tenant-ks',
        createdAt: new Date('2026-03-01T12:00:00.000Z'),
        memberNumber: 'ID-MEMBER',
      },
    })
  ),
  redirectMock: vi.fn(),
  resolveMock: vi.fn(),
  findFirstMock: vi.fn(() =>
    Promise.resolve({
      status: 'active',
      planId: 'asistenca',
      currentPeriodEnd: new Date('2027-03-01T12:00:00.000Z'),
      gracePeriodEndsAt: null as Date | null,
    })
  ),
}));

vi.mock('next/navigation', () => ({
  redirect: hoisted.redirectMock,
}));

vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn((options?: { namespace?: string } | string) =>
    Promise.resolve(getNamespacedTranslation(options))
  ),
  setRequestLocale: vi.fn(),
}));

vi.mock('@/lib/privacy/require-member-acceptance', () => ({
  requireMemberAcceptancePage: async () => {
    const session = await hoisted.getSessionSafeMock();
    return session
      ? { ok: true, authorized: { session, authority: mintTestTenantAuthority('tenant-ks') } }
      : { ok: false, failure: { code: 'UNAUTHORIZED' } };
  },
}));
vi.mock('@/components/privacy/member-acceptance-form', () => ({
  MemberAcceptanceForm: () => null,
}));

vi.mock('@interdomestik/database', () => {
  const db = {
    query: {
      subscriptions: {
        findFirst: hoisted.findFirstMock,
      },
    },
  };
  return {
    and: vi.fn(),
    db,
    withTenantContext: vi.fn((_context: unknown, callback: (tx: typeof db) => unknown) =>
      Promise.resolve(callback(db))
    ),
    eq: vi.fn(),
    subscriptions: {},
  };
});

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, callback: (tx: unknown) => unknown) => callback({}),
}));
vi.mock('@interdomestik/domain-membership-billing/sponsor-coverage', () => ({
  resolveEffectiveMembership: hoisted.resolveMock,
}));

vi.mock('next/link', () => ({
  default: ({ children, href = '#' }: { children: ReactNode; href?: string }) => (
    <a href={href}>{children}</a>
  ),
}));

import MemberCardPage from './page';

describe('MemberCardPage hotline disclaimer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.resolveMock.mockImplementation(
      async () =>
        new Map([
          [
            'member-1',
            {
              source: 'subscription',
              subscription: await hoisted.findFirstMock(),
            },
          ],
        ])
    );
    hoisted.getSessionSafeMock.mockResolvedValue({
      user: {
        id: 'member-1',
        name: 'Test Member',
        tenantId: 'tenant-ks',
        createdAt: new Date('2026-03-01T12:00:00.000Z'),
        memberNumber: 'ID-MEMBER',
      },
    });
    hoisted.findFirstMock.mockResolvedValue({
      status: 'active',
      planId: 'asistenca',
      currentPeriodEnd: new Date('2027-03-01T12:00:00.000Z'),
      gracePeriodEndsAt: null,
    });
  });

  it('renders routing-only hotline copy on the membership card surface', async () => {
    const tree = await MemberCardPage({
      params: Promise.resolve({ locale: 'en' }),
    });

    render(tree);

    expect(hoisted.getSessionSafeMock).toHaveBeenCalledOnce();
    expect(screen.getByText('membership.card.hotline_disclaimer.title')).toBeInTheDocument();
    expect(screen.getByText('membership.card.hotline_disclaimer.body')).toBeInTheDocument();
    expect(
      screen
        .getByTestId('member-membership-card-ready')
        .querySelector('[data-slot="membership-card"]')
    ).toHaveAttribute('data-tone', 'valid');
  });

  it('links back to the localized membership overview, not the dashboard', async () => {
    render(await MemberCardPage({ params: Promise.resolve({ locale: 'sq' }) }));

    const back = screen.getByRole('link', { name: 'membership.card.back_to_membership' });
    expect(back).toHaveAttribute('href', '/sq/member/membership');
    expect(screen.queryByRole('link', { name: /back_to_dashboard/ })).not.toBeInTheDocument();
  });

  it('has no plain buttons on the card', async () => {
    render(await MemberCardPage({ params: Promise.resolve({ locale: 'sq' }) }));
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it.each([
    ['tenant_ks', 'mk', 'tel:+38349900600'],
    ['tenant_mk', 'sq', 'tel:+38970337140'],
    ['tenant_al', 'sq', undefined],
  ])('uses only the confirmed office for %s in %s', async (tenantId, locale, expected) => {
    const session = await hoisted.getSessionSafeMock();
    hoisted.getSessionSafeMock.mockResolvedValueOnce({ user: { ...session.user, tenantId } });

    render(await MemberCardPage({ params: Promise.resolve({ locale }) }));

    const call = screen.queryByRole('link', { name: 'claims.memberCase.help.call' });
    if (expected) expect(call).toHaveAttribute('href', expected);
    else expect(call).not.toBeInTheDocument();
  });

  it('renders the card for a past_due subscription still inside its grace period', async () => {
    hoisted.findFirstMock.mockResolvedValueOnce({
      status: 'past_due',
      planId: 'asistenca',
      currentPeriodEnd: new Date('2027-03-01T12:00:00.000Z'),
      gracePeriodEndsAt: new Date('2999-03-01T12:00:00.000Z'),
    });

    const tree = await MemberCardPage({
      params: Promise.resolve({ locale: 'en' }),
    });

    render(tree);

    const page = screen.getByTestId('member-membership-card-ready');
    expect(page).toBeInTheDocument();
    expect(page.querySelector('[data-slot="membership-card"]')).toHaveAttribute(
      'data-tone',
      'attention'
    );
    expect(hoisted.redirectMock).not.toHaveBeenCalled();
  });

  it('redirects when the subscription is not card-eligible', async () => {
    hoisted.findFirstMock.mockResolvedValueOnce({
      status: 'canceled',
      planId: 'asistenca',
      currentPeriodEnd: new Date('2027-03-01T12:00:00.000Z'),
      gracePeriodEndsAt: null,
    });
    hoisted.redirectMock.mockImplementationOnce((url: string) => {
      throw new Error(`redirect:${url}`);
    });

    await expect(
      MemberCardPage({
        params: Promise.resolve({ locale: 'sq' }),
      })
    ).rejects.toThrow('redirect:/sq/member/membership');

    expect(hoisted.redirectMock).toHaveBeenCalledWith('/sq/member/membership');
  });

  it('redirects to the localized login page when the membership card is opened without a session', async () => {
    hoisted.getSessionSafeMock.mockResolvedValueOnce(null as never);
    hoisted.redirectMock.mockImplementationOnce((url: string) => {
      throw new Error(`redirect:${url}`);
    });

    const step = await MemberCardPage({ params: Promise.resolve({ locale: 'mk' }) });
    expect(step.type).toBe(MemberAcceptanceStep);
    await expect(MemberAcceptanceStep(step.props)).rejects.toThrow('redirect:/mk/login');
    expect(hoisted.resolveMock).not.toHaveBeenCalled();

    expect(hoisted.redirectMock).toHaveBeenCalledWith('/mk/login');
  });
  it('source 1 renders the sponsor plan and period instead of canceled Paddle facts', async () => {
    hoisted.resolveMock.mockResolvedValueOnce(
      new Map([
        [
          'member-1',
          {
            source: 'sponsor',
            planId: 'family',
            windowEnd: new Date('2028-02-01T12:00:00Z'),
            lifecycle: { status: 'active', gracePeriodEndsAt: null, cancelAtPeriodEnd: true },
          },
        ],
      ])
    );
    render(await MemberCardPage({ params: Promise.resolve({ locale: 'en' }) }));
    expect(screen.getByText('FAMILY')).toBeInTheDocument();
    expect(screen.getByText('01/31/2028')).toBeInTheDocument();
  });
  it('source 3 redirects an uncovered legacy sponsor to membership', async () => {
    hoisted.resolveMock.mockResolvedValueOnce(new Map([['member-1', { source: 'none' }]]));
    hoisted.redirectMock.mockImplementationOnce((url: string) => {
      throw new Error(`redirect:${url}`);
    });
    await expect(MemberCardPage({ params: Promise.resolve({ locale: 'en' }) })).rejects.toThrow(
      'redirect:/en/member/membership'
    );
  });
});
