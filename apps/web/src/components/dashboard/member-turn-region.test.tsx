import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
    expect(within(card).queryByText(copy.late_upload)).not.toBeInTheDocument();
    expect(within(card).getByRole('link', { name: copy.open_request })).toHaveAttribute(
      'href',
      '/member/claims/claim-a#information-request-request-a'
    );
  });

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
