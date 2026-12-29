import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  admit: vi.fn(),
  capture: vi.fn(),
  detail: vi.fn(),
  received: vi.fn((_props: unknown) => <div data-testid="received" />),
  requests: vi.fn(),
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
vi.mock('@interdomestik/domain-claims', () => ({ getInformationRequests: mocks.requests }));
vi.mock('@sentry/nextjs', () => ({ captureException: mocks.capture }));
vi.mock('next-intl/server', () => ({ setRequestLocale: vi.fn() }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));

import MemberUploadReceivedPage from './page';

const stored = new Date('2026-12-24T10:20:00.000Z');
const document = { id: 'document-1', name: 'estimate.pdf', storedAt: stored, sentByViewer: true };
const authority = mintTestTenantAuthority('tenant-ks');
const session = { user: { id: 'member-1', role: 'user', tenantId: 'tenant-ks' } };
const evidence = {
  documentId: document.id,
  documentName: document.name,
  submittedAt: stored.toISOString(),
  acknowledgedAt: null,
};
const openRequest: PublicInformationRequest = {
  requestId: 'request-1',
  requestedInformation: 'Repair estimate',
  explanationForMember: 'To assess the damage',
  dueAt: '2026-12-30T10:00:00.000Z',
  createdAt: '2026-12-23T10:00:00.000Z',
  status: 'open',
  fulfilledAt: null,
  fulfilledDocumentId: null,
  slaPosture: 'incomplete',
  progress: 'submitted',
  evidence: [evidence],
};
const otherRequest = {
  ...openRequest,
  requestId: 'request-2',
  evidence: [{ ...evidence, documentId: 'document-2' }],
};

async function page(documentId = 'document-1') {
  render(
    await MemberUploadReceivedPage({
      params: Promise.resolve({ locale: 'sq', id: 'claim-1', documentId }),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.admit.mockResolvedValue({ ok: true, authorized: { session, authority } });
  mocks.detail.mockResolvedValue({
    title: 'Parking damage',
    reference: 'KS-2026-000123',
    documents: [
      document,
      { ...document, id: 'from-office', sentByViewer: false },
      { ...document, id: 'from-another-member', sentByViewer: false },
    ],
  });
  mocks.requests.mockResolvedValue([]);
});

describe('member upload confirmation page', () => {
  it('is closed until the member has accepted', async () => {
    mocks.admit.mockResolvedValue({ ok: false });
    await page();
    expect(screen.getByTestId('acceptance-step-ready')).toBeInTheDocument();
    expect(mocks.detail).not.toHaveBeenCalled();
    expect(mocks.requests).not.toHaveBeenCalled();
  });

  it('shows the stored document, time and case number when there is no request', async () => {
    await page();
    expect(mocks.received).toHaveBeenCalledWith(
      expect.objectContaining({
        documentName: 'estimate.pdf',
        receivedAt: stored.toISOString(),
        reference: 'KS-2026-000123',
        requestId: undefined,
      })
    );
  });

  it('offers only the open request that holds the document, using the admitted member scope', async () => {
    mocks.requests.mockResolvedValue([otherRequest, openRequest]);
    await page();
    expect(mocks.requests).toHaveBeenCalledExactlyOnceWith(
      { user: { ...session.user, role: 'member' } },
      authority,
      'claim-1'
    );
    expect(mocks.received).toHaveBeenCalledWith(
      expect.objectContaining({ claimId: 'claim-1', requestId: openRequest.requestId })
    );
  });

  it('does not offer an open request that holds a different document', async () => {
    mocks.requests.mockResolvedValue([otherRequest]);
    await page();
    expect(mocks.received).toHaveBeenCalledWith(expect.objectContaining({ requestId: undefined }));
  });

  it('does not offer a closed request that holds the document', async () => {
    const fulfilledRequest: PublicInformationRequest = {
      ...openRequest,
      status: 'fulfilled',
      fulfilledAt: '2026-12-25T10:00:00.000Z',
      fulfilledDocumentId: document.id,
    };
    mocks.requests.mockResolvedValue([fulfilledRequest]);
    await page();
    expect(mocks.received).toHaveBeenCalledWith(expect.objectContaining({ requestId: undefined }));
  });

  const waitingRequest: PublicInformationRequest = {
    ...openRequest,
    requestId: 'request-b',
    requestedInformation: 'Photo of the chassis',
    progress: 'awaiting_evidence',
    evidence: [],
  };

  it.each([false, true])('keeps B waiting after a general or stale A upload (%s)', async stale => {
    const closed: PublicInformationRequest = {
      ...otherRequest,
      status: 'fulfilled',
      fulfilledAt: stored.toISOString(),
      fulfilledDocumentId: 'document-2',
    };
    mocks.requests.mockResolvedValue(stale ? [closed, waitingRequest] : [waitingRequest]);
    await page();
    expect(mocks.received).toHaveBeenCalledWith(
      expect.objectContaining({
        documentName: document.name,
        requestId: undefined,
        seen: false,
        closedWithFile: false,
        waitingRequest,
      })
    );
  });

  it('reports acknowledgement and fulfilment only for the exact document', async () => {
    mocks.requests.mockResolvedValue([
      {
        ...openRequest,
        status: 'fulfilled',
        fulfilledAt: stored.toISOString(),
        fulfilledDocumentId: document.id,
        evidence: [{ ...evidence, acknowledgedAt: stored.toISOString() }],
      },
      waitingRequest,
    ]);
    await page();
    expect(mocks.received).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: undefined,
        seen: true,
        closedWithFile: true,
        waitingRequest,
      })
    );
  });

  it('keeps the receipt complete when requests cannot be read', async () => {
    const failure = new Error('requests unavailable');
    mocks.requests.mockRejectedValue(failure);
    await page();
    expect(mocks.received).toHaveBeenCalledWith(
      expect.objectContaining({
        documentName: 'estimate.pdf',
        receivedAt: stored.toISOString(),
        reference: 'KS-2026-000123',
        requestId: undefined,
      })
    );
    expect(mocks.received).toHaveBeenCalledWith(
      expect.objectContaining({
        requestsUnread: true,
        waitingRequest: undefined,
        seen: undefined,
        closedWithFile: undefined,
      })
    );
    expect(screen.getByTestId('received')).toBeInTheDocument();
    expect(screen.queryByTestId('unread')).not.toBeInTheDocument();
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(failure);
  });

  it.each(['unknown', 'from-office', 'from-another-member'])(
    'confirms nothing for the document %s',
    async id => {
      await expect(page(id)).rejects.toThrow('notFound');
      expect(mocks.received).not.toHaveBeenCalled();
      expect(mocks.requests).not.toHaveBeenCalled();
    }
  );

  it('confirms nothing for a case that this member cannot read', async () => {
    mocks.detail.mockResolvedValue(null);
    await expect(page()).rejects.toThrow('notFound');
    expect(screen.queryByTestId('unread')).not.toBeInTheDocument();
    expect(mocks.requests).not.toHaveBeenCalled();
  });

  it('tells a failed read from a missing document and records it', async () => {
    const failure = new Error('database unavailable');
    mocks.detail.mockRejectedValue(failure);
    await page();
    expect(screen.getByTestId('unread')).toBeInTheDocument();
    expect(mocks.requests).not.toHaveBeenCalled();
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(failure);
  });
});
