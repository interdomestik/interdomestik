import { Suspense, type ComponentProps } from 'react';
import type {
  MemberPortalMembership,
  MembershipLifecycleBucket,
} from '@interdomestik/domain-member';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MemberPortalFrame } from './member-portal-frame';
import { PortalMembershipRegion } from './member-portal-membership';
import { MemberPortalRegionBoundary } from './member-portal-region-boundary';
import { PortalActionsRegion, PortalCasesRegion } from './member-portal-runtime';
import {
  buckets,
  copy,
  FAILED_TURN,
  membershipOf,
  NO_REQUEST,
  summaries,
  WITH_REQUEST,
} from './member-portal-runtime-test-support';

vi.mock('@/i18n/routing', () => ({
  Link: (props: ComponentProps<'a'>) => <a data-soft-navigation="true" {...props} />,
}));

const failure = () => Promise.reject(new Error('private failure'));
const INACTIVE: readonly MembershipLifecycleBucket[] = ['none', 'canceled', 'grace_expired'];
const access = () => screen.getByTestId('member-membership-access');
const card = async (membership: MemberPortalMembership) =>
  render(
    await PortalMembershipRegion({ copy, locale: 'sq', promise: Promise.resolve(membership) })
  );
type Actions = Parameters<typeof PortalActionsRegion>[0];
const start = (membership: MemberPortalMembership, rest: Partial<Actions> = {}) =>
  PortalActionsRegion({
    canDraft: true,
    copy,
    locale: 'sq',
    membershipPromise: Promise.resolve(membership),
    promise: Promise.resolve(summaries),
    turnPromise: NO_REQUEST,
    ...rest,
  });

describe('Member portal membership', () => {
  it.each(buckets.map(bucket => [bucket] as const))('says the truth about %s', async bucket => {
    const granted = !INACTIVE.includes(bucket);
    const membership = membershipOf(bucket, granted);
    await card(membership);
    const status = screen.getByText(`Status ${bucket}`);
    expect(status).toHaveAttribute('data-lifecycle-status', bucket);
    expect(access().querySelector('[data-access]')).toHaveAttribute(
      'data-access',
      granted ? 'allowed' : 'denied'
    );
    // The end falls on 31 December in Skopje, so 30 December is the last covered day.
    expect(access()).toHaveTextContent('Current period ends: 30.12.2096');
    // Green only for a membership that runs without a reservation.
    const reserved = granted && !['active', 'trialing'].includes(bucket) ? 'attention' : 'valid';
    expect(access().querySelector('[data-tone]')).toHaveAttribute(
      'data-tone',
      granted ? reserved : 'inactive'
    );
    const { warning } = copy.actions[bucket];
    if (warning) expect(access()).toHaveTextContent(warning);
    else expect(access()).not.toHaveTextContent('Warning');
    expect(screen.getByRole('link')).toHaveAttribute('href', '/member/membership');
  });

  it('invents no period and does not announce the end of a past one', async () => {
    const view = await card(membershipOf('none', false, { currentPeriodEnd: null }));
    expect(access()).not.toHaveTextContent(/period/iu);
    view.unmount();
    await card(membershipOf('canceled', false, { currentPeriodEnd: new Date('2020-01-02') }));
    expect(access()).toHaveTextContent('Period ended: 01.01.2020');
  });

  it('names the last covered day, and never a day before the cover began', async () => {
    const currentPeriodEnd = new Date('2026-12-30T23:30:00.000Z');
    const view = await card(membershipOf('active', true, { currentPeriodEnd }));
    expect(access()).toHaveTextContent('30.12.2026');
    expect(access()).not.toHaveTextContent('31.12.2026');
    view.unmount();
    const currentPeriodStart = new Date('2026-12-31T08:00:00.000Z');
    const hours = new Date('2026-12-31T15:00:00.000Z');
    await card(membershipOf('active', true, { currentPeriodStart, currentPeriodEnd: hours }));
    expect(access()).toHaveTextContent('31.12.2026');
    expect(access()).not.toHaveTextContent('30.12.2026');
  });

  it('does not call a membership active when its period is over', async () => {
    const over = membershipOf('active', false, { coverageEnded: true });
    const view = await card(over);
    expect(screen.queryByText('Status active')).not.toBeInTheDocument();
    // The stored lifecycle stays readable for the lifecycle checks.
    expect(screen.getByText('Status none')).toHaveAttribute('data-lifecycle-status', 'active');
    expect(access().querySelector('[data-tone]')).toHaveAttribute('data-tone', 'inactive');
    view.unmount();
    render(await start(over));
    expect(screen.getByRole('link', { name: /Action none/u })).toHaveAttribute(
      'href',
      '/sq/member/claims/new?mode=drafts'
    );
  });
});

describe('Member portal start row', () => {
  it('maps every lifecycle to one permitted way to start', async () => {
    for (const bucket of buckets) {
      const granted = !INACTIVE.includes(bucket);
      const view = render(await start(membershipOf(bucket, granted)));
      const link = screen.getByRole('link', { name: new RegExp(`Action ${bucket}`, 'u') });
      expect(link).toHaveAttribute('href', `/sq/member/claims/new${granted ? '' : '?mode=drafts'}`);
      expect(link).toHaveTextContent(granted ? copy.home.start_hint : copy.home.draft_hint);
      expect(screen.getByRole('region', { name: 'Actions' })).toBeVisible();
      view.unmount();
    }
  });

  it('offers nothing that the member may not do', async () => {
    const ended = membershipOf('canceled', false);
    expect(await start(ended, { membershipPromise: failure() })).toBeNull();
    render(await start(ended, { canDraft: false }));
    const link = screen.getByRole('link');
    expect(link).toHaveTextContent(`${copy.home.open_membership}${copy.home.draft_hint}`);
    expect(link).toHaveAttribute('href', '/sq/member/membership');
  });

  it('waits for no slower read once one of them finds something open', async () => {
    const active = membershipOf('active', true);
    const never = new Promise<never>(() => {});
    expect(await start(active, { turnPromise: never })).not.toBeNull();
    expect(await start(active, { promise: never, turnPromise: WITH_REQUEST })).not.toBeNull();
  });

  it('leaves the start to the task when nothing is open, and stays when a read failed', async () => {
    const active = membershipOf('active', true);
    const closed = { ...summaries[0]!, status: 'resolved', nextStep: 'complete' } as const;
    expect(await start(active, { promise: Promise.resolve([]) })).toBeNull();
    expect(await start(active, { promise: Promise.resolve([closed]) })).toBeNull();
    for (const rest of [
      { promise: failure() },
      { promise: Promise.resolve([]), turnPromise: FAILED_TURN },
      { promise: Promise.resolve([closed]), turnPromise: WITH_REQUEST },
    ])
      expect(await start(active, rest)).not.toBeNull();
  });
});

describe('Member portal boundaries', () => {
  it('announces loading once, with a hidden placeholder', () => {
    render(<MemberPortalRegionBoundary copy={copy.regions.case} state="loading" />);
    const loading = screen.getByRole('status');
    expect(loading).toHaveTextContent('Loading case');
    expect(loading.closest('[data-region-state="loading"]')).toHaveAttribute('aria-busy', 'true');
    expect(document.querySelector('[aria-hidden="true"]')).toBeVisible();
  });

  it('renders a native retry link with the supplied locale', () => {
    render(
      <MemberPortalRegionBoundary
        copy={copy.regions.case}
        kept={copy.home.kept}
        locale="sq"
        retry="Try again"
        state="error"
      />
    );
    const retry = screen.getByRole('link', { name: 'Try again' });
    expect(retry).toHaveAttribute('href', '/sq/member');
    expect(retry).not.toHaveAttribute('data-soft-navigation');
  });

  it('renders disclaimer and ready regions while Case is pending', async () => {
    const pending = new Promise<never>(() => {});
    function SlowCase(): never {
      throw pending;
    }
    const { container } = render(
      <MemberPortalFrame
        copy={copy}
        actionsRegion={await start(membershipOf('active', true))}
        caseRegion={
          <Suspense
            fallback={<MemberPortalRegionBoundary copy={copy.regions.case} state="loading" />}
          >
            <SlowCase />
          </Suspense>
        }
      />
    );
    const disclaimer = screen.getByTestId('member-portal-disclaimer');
    const details = disclaimer.closest('details')!;
    expect(details).not.toHaveAttribute('open');
    details.open = true;
    const sections = Array.from(container.querySelectorAll('section[aria-label]'));
    expect(sections.map(section => section.getAttribute('aria-label'))).toEqual([
      copy.regions.case.label,
      copy.regions.actions.label,
    ]);
    for (const node of [sections[0]!, screen.getByText('Loading case')])
      expect(
        disclaimer.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING
      ).toBeTruthy();
    expect(disclaimer).toBeVisible();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: copy.home.greeting })).toBeInTheDocument();
    // The frame around the page carries the navigation; the page keeps what that frame lacks.
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Help/u })).toHaveAttribute('href', '/help-now');
    expect(screen.getByRole('link', { name: /Action active/u })).toBeVisible();
    expect(screen.queryByTestId('member-dashboard-ready')).not.toBeInTheDocument();
  });

  it.each(['null', 'reject'] as const)('keeps failed data distinct from empty: %s', async mode => {
    const promise = () => (mode === 'null' ? Promise.resolve(null) : failure());
    // Beside a request the list says itself that it failed; without one the task does.
    const cases = { copy, locale: 'en' as const, promise: promise() };
    expect(await PortalCasesRegion({ ...cases, turnPromise: NO_REQUEST })).toBeNull();
    const view = render(await PortalCasesRegion({ ...cases, turnPromise: WITH_REQUEST }));
    expect(screen.getByRole('alert')).toHaveTextContent('Case unavailable');
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/en/member');
    view.rerender(await PortalMembershipRegion({ copy, locale: 'en', promise: promise() }));
    expect(screen.getByRole('alert')).toHaveTextContent(copy.home.membership_error);
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/en/member');
    expect(screen.queryByTestId('member-membership-access')).not.toBeInTheDocument();
    expect(screen.queryByText('private failure')).not.toBeInTheDocument();
  });
});
