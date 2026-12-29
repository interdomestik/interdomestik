import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import mk from '@/messages/mk/dashboard.json';
import { copy as portal } from './member-portal-runtime-test-support';
import { MemberTurn, type MemberTurnCopy } from './member-turn-region';

vi.mock('@/i18n/routing', () => ({
  Link: ({ prefetch: _prefetch, ...props }: React.ComponentProps<'a'> & { prefetch?: boolean }) => (
    <a {...props} />
  ),
}));

const copy: MemberTurnCopy = {
  title: 'Radha juaj',
  office_deadline: 'Afati i kërkuar nga zyra',
  office_time_zone: 'Ora e Shkupit',
  late_upload: 'Afati i zyrës ka kaluar. Mund ta ngarkoni ende dokumentin.',
  insurer_deadline: 'Afati i siguruesit',
  insurer_unconfirmed: 'Ende i pakonfirmuar.',
  open_request: 'Hapni kërkesën për dokumentin',
  loading: 'Po kontrollohen kërkesat për dokumente…',
  error: 'Kërkesat për dokumente nuk mund të ngarkoheshin.',
};

const request = {
  claimId: 'claim-a',
  requestId: 'request-a',
  requestedInformation: 'Procesverbali i policisë',
  explanationForMember: 'Na duhet për shqyrtim.',
  dueAt: '2026-12-05T23:30:00.000Z',
  waitingClaimIds: ['claim-a'],
};

const renderTurn = (value = request) =>
  render(<MemberTurn copy={copy} home={portal.home} locale="sq" request={value} />);

function openDeadlines(card: HTMLElement) {
  const details = card.querySelector('details')!;
  expect(details).not.toHaveAttribute('open');
  fireEvent.click(within(details).getByText(portal.home.more));
  expect(details).toHaveAttribute('open');
}

describe('member turn', () => {
  beforeEach(() => vi.setSystemTime(new Date('2026-12-05T22:00:00.000Z')));
  afterEach(() => vi.useRealTimers());

  it('shows the localized office deadline and opens the specific request', () => {
    renderTurn();
    const card = screen.getByRole('region', { name: copy.title });
    const headings = within(card).getAllByRole('heading');
    expect(headings.map(heading => heading.textContent)).toEqual([request.requestedInformation]);
    expect(card).toHaveTextContent(request.explanationForMember);
    expect(screen.queryByTestId('member-chassis-art')).not.toBeInTheDocument();
    const summary = card.querySelector('summary');
    expect(summary?.parentElement?.previousElementSibling).toBe(
      within(card).getByRole('link', { name: copy.open_request })
    );
    expect(summary?.querySelector('svg.lucide-chevron-right')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    expect(within(card).getByText(request.explanationForMember)).toBeVisible();
    expect(within(card).getByText('06.12.2026 00:30')).not.toBeVisible();
    openDeadlines(card);
    const officeTime = within(card).getByText('06.12.2026 00:30');
    expect(officeTime).toHaveAttribute('datetime', request.dueAt);
    expect(card).toHaveTextContent(copy.office_time_zone);
    const insurerDeadline = within(card).getByText(`${copy.insurer_deadline}:`);
    expect(insurerDeadline.nextElementSibling).toHaveTextContent(copy.insurer_unconfirmed);
    expect(card.querySelectorAll('time')).toHaveLength(1);
    expect(within(card).getByText(request.explanationForMember)).toBeVisible();
    expect(within(card).queryByText(copy.late_upload)).not.toBeInTheDocument();
    expect(within(card).getByRole('link', { name: copy.open_request })).toHaveAttribute(
      'href',
      '/member/claims/claim-a/upload?request=request-a&step=next'
    );
  });

  it('orders a long MK request before its action and keeps the insurer deadline unconfirmed', () => {
    const labels = mk.dashboard.portal.member_turn;
    const requestedInformation = 'Записник за сообраќајната незгода на паркираното возило';
    const explanationForMember = 'Доставете го записникот за да ги провериме податоците.';
    render(
      <MemberTurn
        home={portal.home}
        copy={{ ...labels, office_time_zone: 'CET' }}
        locale="mk"
        request={{ ...request, requestedInformation, explanationForMember }}
      />
    );
    const region = screen.getByRole('region', { name: 'Ваш ред' });
    openDeadlines(region);
    const card = within(region);
    const action = card.getByRole('link', { name: labels.open_request });
    expect(action).toHaveAttribute(
      'href',
      '/member/claims/claim-a/upload?request=request-a&step=next'
    );
    expect(card.getByText(explanationForMember)).toBeVisible();
    const order = [
      card.getByText(requestedInformation),
      action,
      card.getByText(labels.office_deadline),
      card.getByText(labels.insurer_unconfirmed),
    ];
    for (const [index, node] of order.slice(1).entries()) {
      expect(
        order[index]!.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  });

  it('encodes the case segment and marks the request as a next step', () => {
    renderTurn({ ...request, claimId: 'claim/a?b#c', requestId: 'request a#1' });
    expect(screen.getByRole('link', { name: copy.open_request })).toHaveAttribute(
      'href',
      '/member/claims/claim%2Fa%3Fb%23c/upload?request=request%20a%231&step=next'
    );
  });

  it.each(['new', '.', '..', ''])(
    'keeps the request but links nowhere for unaddressable case id %j',
    claimId => {
      renderTurn({ ...request, claimId });
      const card = screen.getByRole('region', { name: copy.title });
      expect(card).toHaveTextContent(request.requestedInformation);
      expect(card).toHaveTextContent(request.explanationForMember);
      expect(within(card).getByText('06.12.2026 00:30')).toHaveAttribute('datetime', request.dueAt);
      openDeadlines(card);
      expect(within(card).getByText(`${copy.insurer_deadline}:`)).toBeVisible();
      expect(within(card).queryByRole('link')).not.toBeInTheDocument();
      expect(within(card).getByText(request.requestedInformation)).toBeVisible();
      expect(card).not.toHaveTextContent(copy.open_request);
    }
  );

  it('keeps an overdue request actionable', () => {
    vi.setSystemTime(new Date('2026-12-06T00:00:00.000Z'));
    renderTurn();
    const region = screen.getByRole('region', { name: copy.title });
    expect(screen.getByText(copy.late_upload)).toBeVisible();
    expect(screen.getByRole('link', { name: copy.open_request })).toBeVisible();
    expect(screen.getByText('06.12.2026 00:30')).toBeVisible();
    expect(region.querySelector('details')).not.toHaveAttribute('open');
    expect(screen.getByText(copy.insurer_unconfirmed)).not.toBeVisible();
    expect(screen.getByText(request.explanationForMember)).not.toBeVisible();
    openDeadlines(region);
    expect(screen.getByText(copy.late_upload)).toBeVisible();
    expect(screen.getByText(request.explanationForMember)).toBeVisible();
  });
});
