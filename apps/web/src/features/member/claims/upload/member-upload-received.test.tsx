import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
vi.unmock('next-intl');
import mk from '@/messages/mk/claims.json';
import sq from '@/messages/sq/claims.json';

vi.mock('@/i18n/routing', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  getPathname: ({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`,
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href?.toString()} {...props}>
      {children}
    </a>
  ),
}));

import { MemberUploadReceived } from './member-upload-received';

function received(
  locale: 'sq' | 'mk',
  overrides: Partial<Parameters<typeof MemberUploadReceived>[0]> = {}
) {
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'sq' ? sq : mk}>
      <MemberUploadReceived
        caseHref="/member/claims/claim-1"
        caseTitle="Dëm në parking"
        claimId="claim-1"
        documentName="preventivi.pdf"
        locale={locale}
        receivedAt="2026-12-24T10:20:00.000Z"
        reference="KS-2026-000123"
        {...overrides}
      />
    </NextIntlClientProvider>
  );
}

describe('MemberUploadReceived', () => {
  it.each(['sq', 'mk'] as const)('shows reference, document and stored time in %s', locale => {
    received(locale);
    expect(screen.getByTestId('member-upload-reference')).toHaveTextContent('KS-2026-000123');
    expect(screen.getByTestId('member-upload-document')).toHaveTextContent('preventivi.pdf');
    expect(screen.getByTestId('member-upload-received-at')).toHaveTextContent('24.12.2026 11:20');
    const copy = (locale === 'sq' ? sq : mk).claims.memberCase;
    expect(screen.getByText(copy.documents.received)).toBeInTheDocument();
    expect(screen.queryByText(copy.received.pendingReview)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: copy.request.addAnother })).not.toBeInTheDocument();
  });

  it.each([
    ['sq', 'Shtoni edhe një dokument'],
    ['mk', 'Додајте уште еден документ'],
  ] as const)('offers another document for the same request in %s', (locale, label) => {
    received(locale, { requestId: 'request-1' });
    expect(
      screen.getByText((locale === 'sq' ? sq : mk).claims.memberCase.received.pendingReview)
    ).toBeVisible();
    expect(screen.getByRole('link', { name: label })).toHaveAttribute(
      'href',
      '/member/claims/claim-1/upload?request=request-1'
    );
  });

  it('renders one mark per fact in a single ordered reading sequence before the action', () => {
    received('sq', { seen: true, closedWithFile: true });
    const copy = sq.claims.memberCase;
    const facts = screen.getByRole('list');
    expect([...facts.children].map(item => item.textContent)).toEqual([
      copy.phase.sent,
      copy.documents.received,
      copy.request.seen,
      copy.request.closedWith,
    ]);
    for (const fact of facts.children) {
      expect(fact.querySelectorAll('[data-slot="status-mark"]')).toHaveLength(1);
      expect(fact.querySelector('svg')).toBeNull();
    }
    const back = screen.getByRole('link', { name: copy.received.openCase });
    expect(
      back.compareDocumentPosition(screen.getByTestId('member-upload-document')) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it.each(['sq', 'mk'] as const)('marks the remaining request link in %s', locale => {
    received(locale, {
      requestId: 'submitted',
      waitingRequest: {
        requestId: 'waiting',
        requestedInformation: 'Fotoja e numrit të shasisë',
        explanationForMember: 'Për kontroll',
        dueAt: '2096-12-24T10:20:00.000Z',
        createdAt: '2096-12-23T10:20:00.000Z',
        status: 'open',
        fulfilledAt: null,
        fulfilledDocumentId: null,
        slaPosture: 'incomplete',
        evidence: [],
        progress: 'awaiting_evidence',
      },
    });
    const row = screen.getByTestId('member-upload-still-waiting');
    const upload = screen.getByTestId('member-upload-still-waiting-upload');
    expect(row).toContainElement(upload);
    expect(upload).toHaveTextContent('Fotoja e numrit të shasisë');
    expect(upload.querySelector('time')).toHaveAttribute('datetime', '2096-12-24T10:20:00.000Z');
    expect(upload).toHaveAttribute(
      'href',
      `/${locale}/member/claims/claim-1/upload?request=waiting&step=next`
    );
  });

  it('invents neither a time nor a reference', () => {
    received('sq', { receivedAt: null, reference: null });
    expect(screen.getByTestId('member-upload-received-at')).toHaveTextContent(
      sq.claims.memberCase.received.noTime
    );
    expect(screen.queryByTestId('member-upload-reference')).not.toBeInTheDocument();
  });
});
