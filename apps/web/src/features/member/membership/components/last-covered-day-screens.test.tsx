import { render, screen } from '@testing-library/react';
import type { ComponentProps, ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/actions/subscription.core', () => ({
  cancelSubscription: vi.fn(),
  getPaymentUpdateUrl: vi.fn(),
}));
vi.mock('@/app/[locale]/(app)/member/membership/leave-sponsorship.core', () => ({
  leaveCompanyProgramme: vi.fn(),
}));
vi.mock('@/i18n/routing', () => ({
  Link: (props: ComponentProps<'a'>) => <a {...props} />,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('next-intl', () => ({
  useLocale: () => 'sq',
  useTranslations: () => (key: string) => key,
}));
vi.mock('next-intl/server', () => ({
  getLocale: () => Promise.resolve('sq'),
  getTranslations: () =>
    Promise.resolve((key: string, values?: { date?: string }) =>
      values?.date ? `${key} ${values.date}` : key
    ),
}));
vi.mock('./MembershipEntityDisclosureNotice', () => ({
  MembershipEntityDisclosureNotice: () => null,
}));
vi.mock('@/features/admin/users/components/tenant-classification-controls', () => ({
  TenantClassificationControls: () => null,
}));

import { MembershipCard as AgentMembershipCard } from '@/app/[locale]/(agent)/agent/clients/[id]/components/membership-card';
import type { SubscriptionRecord } from '@/app/[locale]/(app)/member/membership/_core';
import { MembershipCard } from '@/app/[locale]/(app)/member/membership/card/membership-card';
import { MembershipInfoCard } from '@/app/[locale]/admin/users/[id]/_components/membership-info-card';
import { AgentUsersSections } from '@/components/agent/agent-users-sections';
import { PortalMembershipRegion } from '@/components/dashboard/member-portal-membership';
import { copy } from '@/components/dashboard/member-portal-runtime-test-support';
import { SponsorCheckoutNotice } from '@/components/pricing/pricing-table/sponsor-checkout-notice';
import { buildCancellationFeedbackMessage } from '../cancellation-feedback';
import { DetailView } from './membership-detail-view';

const LOCALE = 'sq';
const START = new Date('2026-09-01T09:00:00.000Z');
const t = (key: string, values?: Record<string, string | number>): string =>
  values?.date ? `${key} ${values.date}` : key;

const detail = (end: Date, sponsored: boolean) => (
  <DetailView
    subscription={
      {
        id: 'sub',
        provider: null,
        status: 'active',
        planId: 'standard',
        currentPeriodStart: START,
        currentPeriodEnd: end,
        canceledAt: null,
        createdAt: START,
        gracePeriodEndsAt: null,
        ...(sponsored
          ? { sponsorCoverage: { source: 'sponsor', entryId: 'entry', coverageEnd: end } }
          : {}),
      } as unknown as SubscriptionRecord
    }
    documents={[]}
    t={t}
  />
);

/** Every place that shows a person when a membership ends; the number says how often it does. */
const screens: readonly [string, number, (end: Date) => ReactElement | Promise<ReactElement>][] = [
  ['the member page and its timeline', 2, end => detail(end, false)],
  ['the member page under a company', 3, end => detail(end, true)],
  [
    'the member card',
    1,
    end => (
      <MembershipCard
        locale={LOCALE}
        memberLabel="Member"
        memberName="Example"
        memberNumber="M-1"
        memberSince={START}
        subscription={{
          kind: 'membership_proof',
          status: 'active',
          planId: 'standard',
          currentPeriodStart: START,
          currentPeriodEnd: end,
          gracePeriodEndsAt: null,
        }}
        t={t}
      />
    ),
  ],
  [
    'the member home',
    1,
    end =>
      PortalMembershipRegion({
        copy,
        locale: LOCALE,
        promise: Promise.resolve({
          bucket: 'active',
          currentPeriodStart: START,
          currentPeriodEnd: end,
          grantsNewCaseAccess: true,
        }),
      }),
  ],
  [
    'the agent list',
    1,
    end => (
      <AgentUsersSections
        canOpenProfiles
        users={[
          {
            id: 'member',
            name: 'Example',
            email: 'member@example.test',
            role: 'member',
            image: null,
            agentId: null,
            createdAt: START,
            subscription: {
              status: 'active',
              planId: 'standard',
              currentPeriodStart: START,
              currentPeriodEnd: end,
            },
          },
        ]}
      />
    ),
  ],
  [
    'the agent view of one member',
    1,
    end => (
      <AgentMembershipCard
        locale={LOCALE}
        membership={{
          source: 'subscription',
          status: 'active',
          badgeClass: '',
          subscription: null,
          planId: 'standard',
          currentPeriodStart: START,
          currentPeriodEnd: end,
          cancelAtPeriodEnd: false,
        }}
        t={t}
        tCommon={t}
      />
    ),
  ],
  [
    'the admin view: end, coverage end and scheduled end',
    3,
    end =>
      MembershipInfoCard({
        locale: LOCALE,
        membershipSource: 'sponsor',
        coverageEnd: end,
        subscription: {
          planId: 'standard',
          currentPeriodStart: START,
          currentPeriodEnd: end,
          cancelAtPeriodEnd: true,
        },
        membershipStatus: 'scheduled_cancel',
        membershipTone: 'waiting',
        isMembershipProfile: true,
        role: 'member',
        currentTenantId: null,
        canReassignTenant: false,
        tenantOptions: [],
        userId: 'member',
      }),
  ],
  [
    'the company notice on the price page',
    1,
    end => (
      <SponsorCheckoutNotice
        notice={{ key: 'coveredUntil', date: end, start: START }}
        locale={LOCALE}
        t={t}
      />
    ),
  ],
  [
    'the cancellation message',
    1,
    end => (
      <p>
        {buildCancellationFeedbackMessage(
          t,
          {
            coolingOffAppliesSeparately: true,
            currentPeriodEndsAt: end.toISOString(),
            effectiveFrom: 'next_billing_period',
            hasAcceptedEscalation: false,
            refundStatus: 'outside_window',
            refundWindowEndsAt: null,
          },
          LOCALE,
          START
        )}
      </p>
    ),
  ],
];

describe('every screen names the same last covered day', () => {
  describe.each([
    ['an end at Skopje midnight', '2027-08-31T22:00:00.000Z'],
    ['an older end at a clock time', '2027-09-01T09:00:00.000Z'],
  ])('%s', (_name, end) => {
    it.each(screens)('%s', async (_screen, times, build) => {
      const { container } = render(await build(new Date(end)));
      const text = container.textContent ?? '';
      // A wide and a narrow layout may both be in the document, so at least `times`.
      expect(text.split('31.08.2027').length - 1).toBeGreaterThanOrEqual(times);
      expect(text).not.toContain('01.09.2027');
      // A day, never the midnight behind it.
      expect(text).not.toMatch(/31\.08\.2027 \d\d:\d\d/u);
    });
  });

  it.each(screens)(
    '%s: a cover of some hours names its only day',
    async (_screen, times, build) => {
      const { container } = render(await build(new Date('2026-09-01T15:00:00.000Z')));
      const text = container.textContent ?? '';
      expect(text.split('01.09.2026').length - 1).toBeGreaterThanOrEqual(times);
      expect(text).not.toContain('31.08.2026');
    }
  );

  it('keeps the first day of a cover that has not started', () => {
    const date = new Date('2027-08-31T22:00:00.000Z');
    render(<SponsorCheckoutNotice notice={{ key: 'startsOn', date }} locale={LOCALE} t={t} />);
    expect(screen.getByTestId('pricing-sponsor-notice')).toHaveTextContent(
      'sponsorNotice.startsOn 01.09.2027'
    );
  });
});
