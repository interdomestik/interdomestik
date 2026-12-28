import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.unmock('next-intl');
import common from '@/messages/sq/common.json';
import dashboard from '@/messages/sq/dashboard.json';
import memberCase from '@/messages/sq/claims.json';
import membershipCopy from '@/messages/sq/membership.json';
import pricing from '@/messages/sq/pricing.json';
import { formatPublicPlanPrice } from '@/lib/public-plans';

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href?.toString()} {...props}>
      {children}
    </a>
  ),
}));

import {
  MembershipRenewalLink,
  MembershipRenewalNotice,
  MembershipSummary,
} from './membership-summary';

type Membership = NonNullable<Parameters<typeof MembershipSummary>[0]['membership']>;
const copy = memberCase.claims.memberCase.membership;
const running: Membership = {
  cancelAtPeriodEnd: false,
  coverageStatus: undefined,
  currentPeriodStart: new Date('2026-01-31T23:00:00.000Z'),
  // The stored end is exclusive: midnight in Skopje after the last covered day.
  currentPeriodEnd: new Date('2027-01-31T23:00:00.000Z'),
  gracePeriodEndsAt: null,
  // The answer of the domain's access rule, given by the page's read (_core.ts).
  grantsAccess: true,
  provider: 'cash',
  sponsorCoverage: undefined,
  status: 'active',
};

function summary(
  membership?: Partial<Membership> | null,
  props?: Omit<React.ComponentProps<typeof MembershipSummary>, 'membership'>
) {
  const record = membership === null ? undefined : { ...running, ...membership };
  const { container } = render(
    <NextIntlClientProvider
      locale="sq"
      messages={{ ...common, ...dashboard, ...memberCase, ...membershipCopy, ...pricing }}
    >
      <MembershipSummary membership={record} {...props} />
      <MembershipRenewalNotice membership={record} />
      {record ? <MembershipRenewalLink /> : null}
    </NextIntlClientProvider>
  );
  return container.querySelector('[data-slot="membership-card"]');
}

describe('MembershipSummary', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00.000Z') });
  });
  afterEach(() => vi.useRealTimers());

  it('names the last covered day, the notice and that it does not renew by itself', () => {
    expect(summary()).toHaveAttribute('data-tone', 'valid');
    expect(screen.getByTestId('membership-last-covered-day')).toHaveTextContent(
      `${copy.until}: 31.01.2027`
    );
    expect(screen.getByTestId('membership-end-notice')).toHaveTextContent(
      `${copy.notice} ${copy.noRenewal}`
    );
    expect(screen.getByTestId('membership-ask-office')).toHaveAttribute('href', '/member/help');
  });

  it('does not deny a renewal that still happens or that another party decides', () => {
    summary({ provider: 'paddle' });
    expect(screen.getByTestId('membership-end-notice')).not.toHaveTextContent(copy.noRenewal);
  });

  it('says so again once the repeated payment is stopped', () => {
    summary({ provider: 'paddle', cancelAtPeriodEnd: true });
    expect(screen.getByTestId('membership-end-notice')).toHaveTextContent(copy.noRenewal);
  });

  it('never shows a period that is over as running, whatever the stored status says', () => {
    const card = summary({
      currentPeriodStart: new Date('2025-11-30T23:00:00.000Z'),
      currentPeriodEnd: new Date('2026-11-30T23:00:00.000Z'),
      grantsAccess: false,
    });
    expect(card).toHaveAttribute('data-tone', 'inactive');
    expect(card).not.toHaveTextContent(common.common.membershipStatus.active);
    expect(card).toHaveTextContent(`${copy.ended}: 30.11.2026`);
    expect(screen.queryByTestId('membership-end-notice')).not.toBeInTheDocument();
  });

  it.each([
    ['past_due', true, 'attention'],
    ['paused', false, 'inactive'],
    ['pending', false, 'attention'],
    ['incomplete', false, 'attention'],
    ['expired', false, 'inactive'],
    ['canceled', false, 'inactive'],
    ['unpaid', false, 'inactive'],
    ['trialing', true, 'valid'],
  ] as const)('shows %s (access: %s) as %s', (status, grantsAccess, tone) => {
    expect(summary({ status, grantsAccess })).toHaveAttribute('data-tone', tone);
    expect(screen.getByTestId('membership-summary-status')).toHaveTextContent(
      common.common.membershipStatus[status]
    );
  });

  it('keeps an old canceled membership labeled canceled after its period', () => {
    summary({
      status: 'canceled',
      grantsAccess: false,
      currentPeriodEnd: new Date('2026-11-30T23:00:00Z'),
    });
    expect(screen.getByTestId('membership-summary-status')).toHaveTextContent(
      common.common.membershipStatus.canceled
    );
  });

  it('uses the public name and annual price when the page proves the match', () => {
    summary(
      {},
      {
        memberName: 'Liridona Berisha',
        offer: {
          name: pricing.pricing.standard.name,
          price: formatPublicPlanPrice('standard', 'sq'),
          period: pricing.pricing.page.annual,
        },
      }
    );
    expect(screen.getByText('Liridona Berisha')).toBeInTheDocument();
    expect(screen.getByTestId('membership-summary-plan')).toHaveTextContent(
      pricing.pricing.standard.name
    );
    expect(screen.getByTestId('membership-summary-plan')?.textContent).toContain(
      formatPublicPlanPrice('standard', 'sq')
    );
  });

  it('keeps the recorded name of an unverified plan and leaves out the price', () => {
    summary({ plan: { kind: 'membership_workspace_plan', id: 'older-plan', name: 'Older plan' } });
    expect(screen.getByTestId('membership-summary-plan')).toHaveTextContent(/^Older plan$/);
  });

  it.each([
    [{ empty: true }, common.common.membershipStatus.none],
    [{ readFailed: true }, common.common.portalError.title],
  ] as const)('distinguishes an empty membership from a failed read', (props, label) => {
    expect(summary(null, props)).toHaveAttribute('data-tone', 'inactive');
    expect(screen.getByTestId('membership-summary-status')).toHaveTextContent(label);
    expect(screen.queryByTestId('membership-last-covered-day')).not.toBeInTheDocument();
  });

  const yesterday = {
    status: 'past_due' as const,
    provider: 'paddle',
    currentPeriodStart: new Date('2025-12-22T23:00:00.000Z'),
    currentPeriodEnd: new Date('2026-12-22T23:00:00.000Z'),
  };

  it('shows a membership in its grace period as open, with the end of that period', () => {
    const card = summary({ ...yesterday, gracePeriodEndsAt: new Date('2026-12-31T10:00:00.000Z') });
    expect(card).toHaveAttribute('data-tone', 'attention');
    expect(card).toHaveTextContent(common.common.membershipStatus.past_due);
    expect(card).not.toHaveTextContent(common.common.membershipStatus.expired);
    expect(screen.getByTestId('membership-last-covered-day')).toHaveTextContent(
      `${membershipCopy.membership.dunning.grace_deadline_future_label}: 31.12.2026`
    );
  });

  it('shows it as expired once the domain gives no access any more', () => {
    const over = { gracePeriodEndsAt: new Date('2026-12-24T09:00:00.000Z'), grantsAccess: false };
    const card = summary({ ...yesterday, ...over });
    expect(card).toHaveAttribute('data-tone', 'inactive');
    expect(card).toHaveTextContent(common.common.membershipStatus.expired);
    expect(card).toHaveTextContent(`${copy.ended}: 22.12.2026`);
  });

  it('promises nothing without a stored end or without a membership', () => {
    summary({ currentPeriodEnd: null });
    expect(screen.queryByTestId('membership-end-notice')).not.toBeInTheDocument();
    expect(screen.queryByTestId('membership-last-covered-day')).not.toBeInTheDocument();
    expect(summary(null)).toBeNull();
  });
});
