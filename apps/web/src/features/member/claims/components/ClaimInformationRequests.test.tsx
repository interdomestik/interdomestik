import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
vi.unmock('next-intl');
import de from '@/messages/de/claims.json';
import en from '@/messages/en/claims.json';
import sq from '@/messages/sq/claims.json';
import mk from '@/messages/mk/claims.json';
import sr from '@/messages/sr/claims.json';
import {
  ClaimInformationRequests,
  mocks,
  request,
} from './information-request-component-test-support';

it('reports a failed read without inventing an empty request list', () => {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ClaimInformationRequests audience="member" claimId="claim-1" requests={null} />
    </NextIntlClientProvider>
  );
  expect(screen.getByRole('status')).toHaveTextContent('could not be loaded');
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  expect(screen.queryByTestId('claim-information-request')).not.toBeInTheDocument();
});
it.each([
  { locale: 'en', messages: en },
  { locale: 'de', messages: de },
  { locale: 'sq', messages: sq },
  { locale: 'mk', messages: mk },
  { locale: 'sr', messages: sr },
])('renders safe identifiable cards in $locale', ({ locale, messages }) => {
  const { container } = render(
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
      <ClaimInformationRequests audience="member" claimId="claim-1" requests={[request]} />
    </NextIntlClientProvider>
  );
  expect(
    screen.getByRole('region', { name: messages.claims.informationRequests.title })
  ).toBeInTheDocument();
  expect(screen.getByText(request.requestedInformation)).toBeInTheDocument();
  expect(container.querySelector('script')).toBeNull();
  expect(container.querySelector('time')).toHaveAttribute('datetime', request.dueAt);
  const formatted = locale === 'en' ? '01/01/2000 01:00' : '01.01.2000 01:00';
  expect(container.querySelector('time')).toHaveTextContent(formatted);
  expect(container.querySelector('time')?.closest('p')).toHaveTextContent(
    messages.claims.informationRequests.memberTimeZone
  );
  // The member reads whose turn it is and one action; the words of the staff stay with the staff.
  const copy = messages.claims.memberCase;
  expect(screen.getByTestId('information-request-status')).toHaveTextContent(copy.turn.you);
  expect(screen.getByRole('link', { name: copy.case.addDocument })).toHaveAttribute(
    'href',
    `/member/claims/claim-1/upload?request=${request.requestId}`
  );
  expect(container).not.toHaveTextContent(request.requestId);
  expect(screen.queryByTestId('information-request-next-actor')).not.toBeInTheDocument();
});
it.each([
  ['member', '01.01.2000 01:00'],
  ['staff', '00:00 UTC'],
] as const)(
  'renders the %s deadline consistently in different runtime timezones',
  (audience, expected) => {
    const renderDeadline = (timeZone: string) => {
      vi.stubEnv('TZ', timeZone);
      const { container, unmount } = render(
        <NextIntlClientProvider locale="sq" messages={sq} timeZone={timeZone}>
          <ClaimInformationRequests audience={audience} claimId="claim-1" requests={[request]} />
        </NextIntlClientProvider>
      );
      const text = container.querySelector('time')?.textContent;
      unmount();
      return text;
    };
    const serverDeadline = renderDeadline('UTC');
    expect(serverDeadline).toContain(expected);
    expect(renderDeadline('Europe/Berlin')).toBe(serverDeadline);
    expect(renderDeadline('America/Los_Angeles')).toBe(serverDeadline);
  }
);
it('shows a truthful named empty state without inventing a request', () => {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ClaimInformationRequests audience="member" claimId="claim-1" requests={[]} />
    </NextIntlClientProvider>
  );
  const copy = en.claims.informationRequests;
  const region = screen.getByRole('region', { name: copy.title });
  expect(region).toHaveTextContent(copy.empty);
  const empty = screen.getByTestId('information-request-empty');
  const card = empty.closest('[data-slot="card"]');
  expect(card).toContainElement(empty);
  expect(card).toHaveClass('border', 'rounded-[var(--radius-panel)]');
  // The read-recovery gate asserts the region text is exactly the empty copy.
  expect(region.textContent?.trim()).toBe(copy.empty);
  expect(region).not.toHaveFocus();
  expect(screen.queryByTestId('claim-information-request')).not.toBeInTheDocument();
  expect(screen.queryByTestId('claim-information-requests')).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it.each([
  {
    progress: 'awaiting_evidence' as const,
    actor: 'member' as const,
    action: 'uploadEvidence' as const,
  },
  {
    progress: 'submitted' as const,
    actor: 'assignedStaff' as const,
    action: 'reviewEvidence' as const,
  },
  {
    progress: 'acknowledged' as const,
    actor: 'assignedStaff' as const,
    action: 'reviewRequest' as const,
  },
])(
  'shows the open request and the next actor on the staff view for $progress',
  ({ progress, actor, action }) => {
    const evidence =
      progress === 'awaiting_evidence'
        ? []
        : [
            {
              documentId: 'document-1',
              documentName: 'estimate.pdf',
              submittedAt: '2026-09-17T23:30:00.000Z',
              acknowledgedAt: progress === 'acknowledged' ? '2026-09-18T00:00:00.000Z' : null,
            },
          ];
    for (const audience of ['staff'] as const) {
      const { unmount } = render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <ClaimInformationRequests
            audience={audience}
            claimId="claim-1"
            requests={[{ ...request, evidence, progress }]}
          />
        </NextIntlClientProvider>
      );
      expect(screen.getByText(request.requestId)).toBeInTheDocument();
      expect(screen.getByTestId('information-request-status')).toHaveTextContent(
        en.claims.informationRequests.status.open
      );
      expect(screen.getByTestId('information-request-next-actor')).toHaveTextContent(
        en.claims.informationRequests.nextActor[actor]
      );
      expect(screen.getByTestId('information-request-next-action')).toHaveTextContent(
        en.claims.informationRequests.nextAction[action]
      );
      expect(screen.getByText(en.claims.informationRequests.ownerLabel)).toBeInTheDocument();
      expect(
        screen.getByText(request.requestId).closest('section')?.querySelector('time')
      ).toHaveAttribute('datetime', request.dueAt);
      if (evidence[0]) {
        const receiptTime = screen
          .getByText(en.claims.informationRequests.receiptSubmittedAt)
          .querySelector('time');
        expect(receiptTime).toHaveAttribute('datetime', evidence[0].submittedAt);
        expect(receiptTime).toHaveTextContent('09/18/2026 01:30');
      }
      unmount();
    }
  }
);

it('shows request-linked evidence and lets assigned staff acknowledge it once', async () => {
  mocks.acknowledge.mockResolvedValue({
    success: true,
    acknowledgedAt: '2026-09-17T10:00:00.000Z',
  });
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ClaimInformationRequests
        audience="staff"
        canAcknowledge
        claimId="claim-1"
        requests={[
          {
            ...request,
            progress: 'submitted',
            evidence: [
              {
                documentId: 'document-1',
                documentName: 'repair-estimate.pdf',
                submittedAt: '2026-09-17T09:00:00.000Z',
                acknowledgedAt: null,
              },
            ],
          },
        ]}
      />
    </NextIntlClientProvider>
  );

  const receiptTime = screen.getByText('Submitted on').querySelector('time');
  expect(receiptTime).toHaveAttribute('datetime', '2026-09-17T09:00:00.000Z');
  expect(receiptTime).toHaveTextContent('09/17/2026 11:00');
  expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute(
    'href',
    '/api/documents/document-1/download'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Acknowledge evidence' }));
  await waitFor(() => {
    expect(mocks.acknowledge).toHaveBeenCalledWith({
      claimId: 'claim-1',
      documentId: 'document-1',
      requestId: request.requestId,
    });
    expect(screen.getByRole('status')).toHaveTextContent('Evidence acknowledged.');
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });
});

it('keeps the request visible and shows retry feedback when acknowledgement rejects', async () => {
  mocks.refresh.mockClear();
  mocks.acknowledge.mockRejectedValueOnce(new Error('temporary failure'));
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ClaimInformationRequests
        audience="staff"
        canAcknowledge
        claimId="claim-1"
        requests={[
          {
            ...request,
            progress: 'submitted',
            evidence: [
              {
                documentId: 'document-1',
                documentName: 'repair-estimate.pdf',
                submittedAt: '2026-09-17T09:00:00.000Z',
                acknowledgedAt: null,
              },
            ],
          },
        ]}
      />
    </NextIntlClientProvider>
  );

  fireEvent.click(screen.getByRole('button', { name: 'Acknowledge evidence' }));

  await waitFor(() => {
    expect(screen.getByRole('status')).toHaveTextContent(
      'Evidence could not be acknowledged. Refresh and try again.'
    );
  });
  expect(screen.getByText('repair-estimate.pdf')).toBeInTheDocument();
  expect(mocks.refresh).not.toHaveBeenCalled();
});

it('shows the acknowledgement and a failed download in the closed confirmation summary', async () => {
  const evidence = {
    documentId: 'doc-1',
    documentName: 'estimate.pdf',
    submittedAt: '2000-01-01T00:00:00.000Z',
    acknowledgedAt: '2000-01-01T01:00:00.000Z',
  };
  const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', fetcher);
  try {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <ClaimInformationRequests
          audience="member"
          claimId="claim-1"
          showConfirmation
          requests={[{ ...request, evidence: [evidence], progress: 'acknowledged' }]}
        />
      </NextIntlClientProvider>
    );
    const summary = container.querySelector('summary')!;
    const details = summary.closest('details')!;
    expect(details.open).toBe(false);
    const seen = within(summary).queryByText(en.claims.memberCase.request.seen);
    details.open = true;
    fireEvent.click(screen.getByRole('button', { name: en.claims.informationRequests.download }));
    details.open = false;
    await waitFor(() =>
      expect(details.querySelector('[data-member-section-error]')).not.toBeNull()
    );
    expect(details.open).toBe(false);
    expect(
      within(summary).getByText(en.claims.informationRequests.downloadError)
    ).toBeInTheDocument();
    expect(seen).toBeVisible();
  } finally {
    vi.unstubAllGlobals();
  }
});
