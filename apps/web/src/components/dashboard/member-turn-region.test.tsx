import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import mk from '@/messages/mk/dashboard.json';
import { MemberTurnRegion, type MemberTurnCopy, type MemberTurnResult } from './member-turn-region';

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
  open_request: 'Hap kërkesën për dokumentin',
  earliest: 'Kjo është kërkesa me afatin më të hershëm.',
  loading: 'Po kontrollohen kërkesat për dokumente…',
  error: 'Kërkesat për dokumente nuk mund të ngarkoheshin.',
};

const request = {
  claimId: 'claim-a',
  requestId: 'request-a',
  requestedInformation: 'Procesverbali i policisë',
  explanationForMember: 'Na duhet për shqyrtim.',
  dueAt: '2026-12-05T23:30:00.000Z',
};

async function renderRegion(result: MemberTurnResult) {
  return render(
    await MemberTurnRegion({
      copy,
      locale: 'sq',
      promise: Promise.resolve(result),
      retry: 'Riprovoni',
    })
  );
}

describe('member turn', () => {
  beforeEach(() => vi.setSystemTime(new Date('2026-12-05T22:00:00.000Z')));
  afterEach(() => vi.useRealTimers());

  it('shows the localized office deadline and opens the specific request', async () => {
    await renderRegion({ ok: true, request });
    const card = screen.getByRole('region', { name: copy.title });
    expect(card).toHaveTextContent(request.requestedInformation);
    expect(card).toHaveTextContent(request.explanationForMember);
    const officeTime = within(card).getByText('06.12.2026 00:30');
    expect(officeTime).toHaveAttribute('datetime', request.dueAt);
    expect(card).toHaveTextContent(copy.office_time_zone);
    const insurerDeadline = within(card).getByText(copy.insurer_deadline);
    expect(insurerDeadline.nextElementSibling).toHaveTextContent(copy.insurer_unconfirmed);
    expect(card.querySelectorAll('time')).toHaveLength(1);
    // More requests can be open than the one that is read.
    expect(within(card).getByText(copy.earliest)).toBeVisible();
    expect(within(card).queryByText(copy.late_upload)).not.toBeInTheDocument();
    expect(within(card).getByRole('link', { name: copy.open_request })).toHaveAttribute(
      'href',
      '/member/claims/claim-a#information-request-request-a'
    );
  });

  it('orders a long MK request before its action and keeps the insurer deadline unconfirmed', async () => {
    const labels = mk.dashboard.portal.member_turn;
    const requestedInformation = 'Записник за сообраќајната незгода на паркираното возило';
    const explanationForMember = 'Доставете го записникот за да ги провериме податоците.';
    render(
      await MemberTurnRegion({
        copy: { ...labels, office_time_zone: 'CET' },
        locale: 'mk',
        promise: Promise.resolve({
          ok: true,
          request: { ...request, requestedInformation, explanationForMember },
        }),
        retry: mk.dashboard.portal.membership_status.retry,
      })
    );
    const card = within(screen.getByRole('region', { name: 'Ваш ред' }));
    const action = card.getByRole('link', { name: labels.open_request });
    expect(action).toHaveAttribute('href', '/member/claims/claim-a#information-request-request-a');
    const order = [
      card.getByText(requestedInformation),
      card.getByText(explanationForMember),
      card.getByText(labels.office_deadline),
      action,
      card.getByText(labels.insurer_unconfirmed),
    ];
    for (const [index, node] of order.slice(1).entries()) {
      expect(
        order[index]!.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  });

  it('encodes the case segment and keeps the anchored request fragment', async () => {
    await renderRegion({
      ok: true,
      request: { ...request, claimId: 'claim/a?b#c', requestId: 'request a#1' },
    });
    expect(screen.getByRole('link', { name: copy.open_request })).toHaveAttribute(
      'href',
      '/member/claims/claim%2Fa%3Fb%23c#information-request-request%20a%231'
    );
  });

  it.each(['new', '.', '..', ''])(
    'keeps the request but links nowhere for unaddressable case id %j',
    async claimId => {
      await renderRegion({ ok: true, request: { ...request, claimId } });
      const card = screen.getByRole('region', { name: copy.title });
      expect(card).toHaveTextContent(request.requestedInformation);
      expect(card).toHaveTextContent(request.explanationForMember);
      expect(within(card).getByText('06.12.2026 00:30')).toHaveAttribute('datetime', request.dueAt);
      expect(within(card).getByText(copy.insurer_deadline)).toBeVisible();
      expect(within(card).queryByRole('link')).not.toBeInTheDocument();
      expect(card).not.toHaveTextContent(copy.open_request);
    }
  );

  it('keeps an overdue request actionable', async () => {
    vi.setSystemTime(new Date('2026-12-06T00:00:00.000Z'));
    await renderRegion({ ok: true, request });
    expect(screen.getByText(copy.late_upload)).toBeVisible();
    expect(screen.getByRole('link', { name: copy.open_request })).toBeVisible();
  });

  it('omits the turn when there is no action to take', async () => {
    await renderRegion({ ok: true, request: null });
    expect(screen.queryByRole('region', { name: copy.title })).not.toBeInTheDocument();
    expect(screen.getByTestId('member-turn-empty')).not.toBeVisible();
  });

  it('renders a localized retry on a read failure', async () => {
    await renderRegion({ ok: false });
    expect(screen.getByRole('alert')).toHaveTextContent(copy.error);
    expect(screen.getByRole('link', { name: 'Riprovoni' })).toHaveAttribute('href', '/sq/member');
    expect(screen.queryByTestId('member-turn')).not.toBeInTheDocument();
  });
});
