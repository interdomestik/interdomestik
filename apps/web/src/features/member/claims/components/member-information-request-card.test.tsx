import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
vi.unmock('next-intl');
import mk from '@/messages/mk/claims.json';
import sq from '@/messages/sq/claims.json';

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href?.toString()} data-testid={undefined} className={props.className}>
      {children}
    </a>
  ),
}));

import { MemberInformationRequestCard } from './member-information-request-card';

const copies = { sq, mk };
const base: PublicInformationRequest = {
  requestId: '12345678-1234-4234-8234-123456789012',
  requestedInformation: 'Preventivi i servisit',
  explanationForMember: 'Na duhet për krahasim.',
  dueAt: '2026-12-29T11:00:00.000Z',
  status: 'open',
  fulfilledAt: null,
  fulfilledDocumentId: null,
  slaPosture: 'incomplete',
  createdAt: '2026-12-22T10:00:00.000Z',
  evidence: [],
  progress: 'awaiting_evidence',
};
const document = {
  documentId: 'document-1',
  documentName: 'preventivi.pdf',
  submittedAt: '2026-12-24T10:20:00.000Z',
  acknowledgedAt: null,
};

function card(overrides: Partial<PublicInformationRequest> = {}, locale: 'sq' | 'mk' = 'sq') {
  render(
    <NextIntlClientProvider locale={locale} messages={copies[locale]}>
      <MemberInformationRequestCard claimId="claim-1" request={{ ...base, ...overrides }} />
    </NextIntlClientProvider>
  );
  return screen.getByTestId('claim-information-request');
}
const status = () => screen.getByTestId('information-request-status');

describe('MemberInformationRequestCard', () => {
  it.each(['sq', 'mk'] as const)('says what, why and until when, without an id, in %s', locale => {
    const copy = copies[locale].claims.memberCase;
    const node = card({}, locale);
    expect(within(node).getByRole('heading', { name: base.requestedInformation })).toBeVisible();
    expect(node).toHaveTextContent(base.explanationForMember);
    expect(node.querySelector('time')).toHaveAttribute('datetime', base.dueAt);
    expect(node.querySelector('time')).toHaveTextContent('29.12.2026 12:00');
    expect(status()).toHaveTextContent(copy.turn.you);
    expect(status()).toHaveAttribute('data-tone', 'turn');
    expect(node).not.toHaveTextContent(base.requestId);
    expect(screen.getByRole('link', { name: copy.case.addDocument })).toHaveAttribute(
      'href',
      `/member/claims/claim-1/upload?request=${base.requestId}`
    );
  });

  it('hands the turn to the office once a document is there', () => {
    const copy = sq.claims.memberCase;
    const node = card({ evidence: [document], progress: 'submitted' });
    expect(status()).toHaveTextContent(copy.turn.office);
    expect(node).toHaveTextContent('preventivi.pdf');
    expect(node).toHaveTextContent(`${copy.received.at} 24.12.2026 11:20`);
    expect(node).not.toHaveTextContent(copy.request.seen);
    expect(node).toHaveTextContent(copy.received.pendingReview);
    expect(node).not.toHaveTextContent(copy.request.closedWith);
    expect(screen.getByRole('link', { name: copy.request.addAnother })).toBeVisible();
  });

  it('says that the office has seen a document only when it is recorded', () => {
    const seen = { ...document, acknowledgedAt: '2026-12-24T12:00:00.000Z' };
    expect(card({ evidence: [seen], progress: 'acknowledged' })).toHaveTextContent(
      sq.claims.memberCase.request.seen
    );
  });

  it('closes a finished request, with its document and without an upload', () => {
    const copy = sq.claims.memberCase;
    const node = card({
      status: 'fulfilled',
      progress: 'acknowledged',
      evidence: [document],
      fulfilledAt: '2026-12-24T12:00:00.000Z',
      fulfilledDocumentId: 'document-1',
    });
    expect(status()).toHaveTextContent(copy.request.closed);
    expect(node).toHaveTextContent(copy.request.closedWith);
    expect(node).not.toHaveTextContent(copy.received.pendingReview);
    expect(node).not.toHaveTextContent('29.12.2026');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
