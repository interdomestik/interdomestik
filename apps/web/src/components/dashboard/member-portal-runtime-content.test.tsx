import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en/claims.json';
import type { ComponentProps } from 'react';
import type { CaseSummary } from '@interdomestik/domain-member';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { formatNumber } from '@/lib/utils/number';
import { formatPilotDate, formatPilotDateTime } from '@/lib/utils/date';
import deMessages from '@/messages/de/dashboard.json';
import enMessages from '@/messages/en/dashboard.json';
import mkMessages from '@/messages/mk/dashboard.json';
import sqMessages from '@/messages/sq/dashboard.json';
import srMessages from '@/messages/sr/dashboard.json';

import { PortalCasesRegion } from './member-portal-runtime';
import {
  copy,
  NO_REQUEST,
  request,
  summaries,
  WITH_REQUEST,
} from './member-portal-runtime-test-support';

vi.unmock('next-intl');
vi.mock('@/i18n/routing', () => ({
  Link: (props: ComponentProps<'a'>) => <a data-soft-navigation="true" {...props} />,
}));

function leafPaths(value: unknown, prefix = ''): string[] {
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof child === 'object' && child !== null ? leafPaths(child, path) : [path];
  });
}
const PATHS =
  'actions.active|actions.active_in_grace|actions.canceled|actions.grace_expired|actions.none|actions.scheduled_cancel|actions.trialing|disclaimer|home.add_photo|home.all_cases|home.calm_lead|home.chassis_hint|home.chassis_missing|home.check_phase|home.draft_hint|home.greeting|home.greeting_plain|home.help_hint|home.help_label|home.kept|home.membership_error|home.my_cases|home.none|home.office_assessment|home.open_case|home.open_cases|home.open_membership|home.quick_access|home.report_accident|home.several|home.several_hint|home.start_hint|home.total|home.view_progress|member_turn.error|member_turn.insurer_deadline|member_turn.insurer_unconfirmed|member_turn.late_upload|member_turn.loading|member_turn.office_deadline|member_turn.open_request|member_turn.title|membership_status.period_ended|membership_status.period_ends|membership_status.retry|membership_status.statuses.active|membership_status.statuses.active_in_grace|membership_status.statuses.canceled|membership_status.statuses.grace_expired|membership_status.statuses.none|membership_status.statuses.scheduled_cancel|membership_status.statuses.trialing|navigation.help_now|navigation.membership|next_steps.court_schedule|next_steps.external_response|next_steps.member_action|next_steps.review_case|next_steps.team_review|regions.actions.label|regions.case.error|regions.case.label|regions.case.loading|title|warnings.active_in_grace|warnings.grace_expired|warnings.scheduled_cancel';

type Cases = Parameters<typeof PortalCasesRegion>[0];
const show = async (cases: CaseSummary[], rest: Partial<Cases> = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      {await PortalCasesRegion({
        copy,
        locale: 'en',
        promise: Promise.resolve(cases),
        turnPromise: NO_REQUEST,
        ...rest,
      })}
    </NextIntlClientProvider>
  );
const row = (name: RegExp) => screen.getByRole('link', { name });
const [submitted, draft] = summaries as [CaseSummary, CaseSummary];

describe('Member portal', () => {
  it('renders each case once, with its phase or draft label', async () => {
    await show(summaries);
    expect(screen.getByRole('heading', { level: 2, name: 'Case' })).toBeVisible();
    expect(row(/CLM-001/u)).toHaveTextContent(
      'CLM-001SubmittedSubmitted, 1 of 5The office is working'
    );
    expect(row(/Property damage case/u)).toHaveTextContent('Property damage caseDraft');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    for (const internal of ['claim-1', 'member_action', 'team_review', '2026-08-29'])
      expect(screen.queryByText(new RegExp(internal, 'u'))).not.toBeInTheDocument();
  });

  it('separates the draft status and its reference in the row and link name', async () => {
    await show([{ ...draft, reference: 'ZZ-833A597E' }]);
    const link = row(/Property damage case/u);
    expect(link).toHaveTextContent('Draft ZZ-833A597E');
    expect(link).toHaveAccessibleName(/Draft ZZ-833A597E$/u);
  });

  it('marks the case of the open request and puts it first', async () => {
    const other = { ...submitted, id: 'claim-9', reference: 'CLM-009' };
    await show([other, submitted], { turnPromise: WITH_REQUEST });
    const [first, second] = screen.getAllByRole('listitem');
    expect(first).toHaveTextContent('CLM-001SubmittedSubmitted, 1 of 5Your turn');
    expect(second).toHaveTextContent('CLM-009SubmittedSubmitted, 1 of 5The office is working');
    expect(second).not.toHaveTextContent('Your turn');
  });

  it('says so in every case that waits for a document', async () => {
    const other = { ...submitted, id: 'claim-9', reference: 'CLM-009' };
    const third = { ...submitted, id: 'claim-5', reference: 'CLM-005' };
    const turn = { ...request, waitingClaimIds: ['claim-1', 'claim-9'] };
    await show([third, other, submitted], {
      turnPromise: Promise.resolve({ ok: true, request: turn }),
    });
    expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'CLM-009SubmittedSubmitted, 1 of 5Your turn',
      'CLM-001SubmittedSubmitted, 1 of 5Your turn',
      'CLM-005SubmittedSubmitted, 1 of 5The office is working',
    ]);
  });

  it('tells two cases with the same name apart', async () => {
    const title = 'Parking damage';
    const dated = { ...submitted, title, reference: null };
    const view = await show([
      { ...submitted, id: 'a', title },
      { ...submitted, id: 'b', title, reference: 'CLM-002' },
      dated,
      { ...dated, id: 'c', occurredAt: '2026-08-29T14:00:00.000Z' },
    ]);
    expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual([
      `${title}SubmittedSubmitted, 1 of 5The office is working CLM-001`,
      `${title}SubmittedSubmitted, 1 of 5The office is working CLM-002`,
      `${title}SubmittedSubmitted, 1 of 5The office is working ${formatPilotDateTime(dated.occurredAt, 'en', '')}`,
      `All casesTotal: ${formatNumber(4, 'en')}`,
    ]);
    view.unmount();
    // Two without a reference, updated on one day.
    await show([dated, { ...dated, id: 'c', occurredAt: '2026-08-29T14:00:00.000Z' }]);
    const [first, second] = screen.getAllByRole('link').map(link => link.textContent);
    expect(first).not.toBe(second);
  });

  it('shows the first three and leads to all of them, open cases before closed ones', async () => {
    const closed = { ...submitted, status: 'resolved', nextStep: 'complete' } as const;
    const cases = [
      { ...closed, id: 'a', reference: 'CLM-A' },
      { ...submitted, id: 'b', reference: 'CLM-B' },
      { ...submitted, id: 'c', reference: 'CLM-C' },
      draft,
    ];
    await show(cases);
    expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'Property damage caseDraft',
      'CLM-BSubmittedSubmitted, 1 of 5The office is working',
      'CLM-CSubmittedSubmitted, 1 of 5The office is working',
      `All casesTotal: ${formatNumber(4, 'en')}`,
    ]);
    expect(row(/All cases/u)).toHaveAttribute('href', '/member/claims');
  });

  it('says nothing about an empty list; the task does', async () => {
    const { container } = await show([]);
    expect(container).toBeEmptyDOMElement();
  });

  it('maps one unambiguous detail link to each represented case', async () => {
    await show([submitted, { ...draft, id: 'claim-3/../?&%#', reference: '   ', title: 'Travel' }]);
    expect(row(/CLM-001/u)).toHaveAttribute('href', '/member/claims/claim-1');
    expect(row(/Travel/u)).toHaveAttribute('href', '/member/claims/claim-3%2F..%2F%3F%26%25%23');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each(['new', '.', '..', ''])(
    'keeps the case but links nowhere for unaddressable case id %j',
    async id => {
      await show([{ ...submitted, id }, draft]);
      expect(screen.getByText('CLM-001').closest('li')).toHaveTextContent('Submitted');
      expect(screen.getByText('CLM-001').closest('a')).toBeNull();
      expect(screen.getAllByRole('link')).toHaveLength(1);
    }
  );

  it('adds a localized date or list position to a case without a name', async () => {
    const dated = { ...submitted, reference: ' ', title: ' ' };
    await show([dated, { ...submitted, id: 'b', occurredAt: null, reference: null, title: '' }]);
    for (const place of [formatPilotDate(dated.occurredAt, 'en', ''), formatNumber(2, 'en')])
      expect(screen.getByText(`Reference unavailable · ${place}`)).toBeVisible();
  });

  it('keeps four catalog contracts aligned', () => {
    expect(deMessages.dashboard.portal.regions.case.label).toBe('Ihre Fälle');
    expect(srMessages.dashboard.portal.regions.case.label).toBe('Vaši slučajevi');
    // Someone else acts in court: no order to the member.
    expect(sqMessages.dashboard.portal.next_steps.court_schedule).toBe(
      'Rasti juaj është në gjykatë'
    );
    const catalogs = [enMessages, mkMessages, sqMessages, srMessages];
    const portals = catalogs.map(({ dashboard }) => dashboard.portal);
    for (const portal of [...portals, deMessages.dashboard.portal]) {
      expect(
        leafPaths(portal)
          .sort((a, b) => a.localeCompare(b))
          .join('|')
      ).toBe(PATHS);
    }
    expect(new Set(portals.map(portal => portal.title))).toHaveLength(4);
    expect(new Set(portals.map(portal => portal.next_steps.review_case))).toHaveLength(4);
    for (const portal of portals) {
      expect(portal.warnings.active_in_grace).not.toBe(portal.actions.active_in_grace);
      expect(portal.warnings.grace_expired).not.toBe(portal.actions.grace_expired);
      expect(portal.warnings.scheduled_cancel).not.toBe(portal.actions.scheduled_cancel);
      expect(portal.next_steps.review_case).not.toBe(portal.next_steps.member_action);
    }
  });
});
