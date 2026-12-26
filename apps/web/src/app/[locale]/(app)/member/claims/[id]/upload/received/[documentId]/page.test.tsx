import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  admit: vi.fn(),
  capture: vi.fn(),
  detail: vi.fn(),
  received: vi.fn((_props: unknown) => <div data-testid="received" />),
  notFound: vi.fn(() => {
    throw new Error('notFound');
  }),
}));
vi.mock('@/lib/privacy/require-member-acceptance', () => ({
  requireMemberAcceptancePage: mocks.admit,
}));
vi.mock('@/components/privacy/member-acceptance-step', () => ({
  MemberAcceptanceStep: () => <div data-testid="acceptance-step-ready" />,
}));
vi.mock('@/features/claims/tracking/server/getMemberClaimDetail', () => ({
  getMemberClaimDetail: mocks.detail,
}));
vi.mock('@/features/member/claims/upload/member-upload-received', () => ({
  MemberUploadReceived: (props: unknown) => mocks.received(props),
}));
vi.mock('@/features/member/claims/upload/member-upload-unread', () => ({
  MemberUploadUnread: () => <div data-testid="unread" />,
}));
vi.mock('@sentry/nextjs', () => ({ captureException: mocks.capture }));
vi.mock('next-intl/server', () => ({ setRequestLocale: vi.fn() }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));

import MemberUploadReceivedPage from './page';

const stored = new Date('2026-12-24T10:20:00.000Z');
const document = { id: 'document-1', name: 'estimate.pdf', storedAt: stored, sentByViewer: true };
async function page(documentId = 'document-1') {
  render(
    await MemberUploadReceivedPage({
      params: Promise.resolve({ locale: 'sq', id: 'claim-1', documentId }),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.admit.mockResolvedValue({ ok: true });
  mocks.detail.mockResolvedValue({
    title: 'Parking damage',
    reference: 'KS-2026-000123',
    documents: [document, { ...document, id: 'from-office', sentByViewer: false }],
  });
});

describe('member upload confirmation page', () => {
  it('is closed until the member has accepted', async () => {
    mocks.admit.mockResolvedValue({ ok: false });
    await page();
    expect(screen.getByTestId('acceptance-step-ready')).toBeInTheDocument();
    expect(mocks.detail).not.toHaveBeenCalled();
  });

  it('shows the stored document, its time and the case number', async () => {
    await page();
    expect(mocks.received).toHaveBeenCalledWith(
      expect.objectContaining({
        documentName: 'estimate.pdf',
        receivedAt: stored.toISOString(),
        reference: 'KS-2026-000123',
      })
    );
  });

  it.each(['unknown', 'from-office'])('confirms nothing for the document %s', async id => {
    await expect(page(id)).rejects.toThrow('notFound');
    expect(mocks.received).not.toHaveBeenCalled();
  });

  it('confirms nothing for a case that this member cannot read', async () => {
    mocks.detail.mockResolvedValue(null);
    await expect(page()).rejects.toThrow('notFound');
    expect(screen.queryByTestId('unread')).not.toBeInTheDocument();
  });

  it('tells a failed read from a missing document and records it', async () => {
    const failure = new Error('database unavailable');
    mocks.detail.mockRejectedValue(failure);
    await page();
    expect(screen.getByTestId('unread')).toBeInTheDocument();
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(failure);
  });
});
