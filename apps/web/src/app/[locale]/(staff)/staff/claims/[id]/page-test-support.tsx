import '@/lib/open-staff-case.test-support';
import './page-contact-mocks.setup';
import './page-translation-mocks.setup';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { buildCommercialHandlingScopeSnapshot } from '@interdomestik/domain-claims/staff-claims/commercial-handling-scope';

const hoisted = vi.hoisted(() => ({
  readNoFeeEvidenceMock: vi.fn(
    (
      _authority: unknown,
      _claimId: string
    ): Promise<{ reasonCode: string; documentedAt: string } | null> => Promise.resolve(null)
  ),
  claimActionPanelMock: vi.fn(),
  current: { session: null as unknown, authority: null as TenantAuthority | null },
  getInformationRequestsMock: vi.fn(() => Promise.resolve([])),
  getSessionMock: vi.fn(() =>
    Promise.resolve({
      user: {
        id: 'staff-1',
        tenantId: 'tenant-ks',
        role: 'staff',
        branchId: 'branch-a' as string | null,
      },
    })
  ),
  readStaffCaseQueueAttentionMock: vi.fn(() =>
    Promise.resolve({
      nextActor: 'untracked' as const,
      overdueFollowUpDueAt: null,
    })
  ),
  getStaffClaimDetailMock: vi.fn(() =>
    Promise.resolve({
      claim: {
        id: 'claim-1',
        claimNumber: 'KS-0001',
        title: 'Broken windscreen',
        status: 'negotiation',
        staffId: 'staff-1',
        stageLabel: 'Negotiation',
        submittedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
      member: {
        id: 'member-1',
        fullName: 'Member One',
        membershipNumber: 'MEM-001',
      },
      agent: {
        id: 'agent-1',
        name: 'Agent One',
      },
      matterAllowance: {
        allowanceTotal: 2,
        consumedCount: 0,
        remainingCount: 2,
        windowStart: '2026-01-01T00:00:00.000Z',
        windowEnd: '2026-12-31T23:59:59.000Z',
      },
      recoveryDecision: {
        status: 'pending',
        decidedAt: null,
        explanation: null,
        declineReasonCode: null,
        staffLabel: 'Pending staff decision',
        memberLabel: null,
        memberDescription: null,
      },
      acceptedRecoveryPrerequisites: {
        agreementReady: false,
        canMoveForward: false,
        collectionPathReady: false,
        commercialScope: buildCommercialHandlingScopeSnapshot({
          claimCategory: 'vehicle',
        }),
        isAcceptedRecoveryDecision: false,
      },
      commercialAgreement: null,
      successFeeCollection: null,
    })
  ),
  getPublicStatusHistoryCoreMock: vi.fn(
    (): Promise<
      Array<{ id: string; note: string | null; toStatus: string | null; createdAt: Date | null }>
    > => Promise.resolve([])
  ),
  getStaffAssignmentOptionsMock: vi.fn(() => Promise.resolve([])),
  getMessagesForClaimCoreMock: vi.fn(() => Promise.resolve({ success: true, messages: [] })),
  getAssignedStaffClaimDocumentsMock: vi.fn(
    (): ReturnType<
      typeof import('@/features/staff/claims/server/get-assigned-claim-documents').getAssignedStaffClaimDocuments
    > => Promise.resolve({ page: 1, documents: [], hasNextPage: false })
  ),
  getRegisterPickerDocumentsMock: vi.fn(() => Promise.resolve([])),
  messagingPanelMock: vi.fn(
    ({
      allowInternal,
      claimId,
      currentUser,
      fetchOnMount,
      initialReadFailed,
    }: Readonly<{
      allowInternal?: boolean;
      claimId: string;
      currentUser: { role: string };
      fetchOnMount?: boolean;
      initialReadFailed?: boolean;
    }>) => (
      <div
        data-testid="staff-claim-messaging-panel"
        data-allow-internal={String(Boolean(allowInternal))}
        data-claim-id={claimId}
        data-fetch-on-mount={String(fetchOnMount ?? true)}
        data-initial-read-failed={String(Boolean(initialReadFailed))}
        data-role={currentUser.role}
      />
    )
  ),
}));

vi.mock('@/features/claims/communication/claim-message-summary', () => ({
  ClaimMessageSummary: () => <section data-testid="claim-message-summary" />,
}));
vi.mock('@/features/claims/communication/branch-manager-status-history', () => ({
  BranchManagerStatusHistory: () => (
    <section id="staff-status-history" data-testid="staff-status-history" />
  ),
}));

vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: () => {
    throw new Error('notFound');
  },
}));

vi.mock('@/features/staff/claims/server/authorize-staff-claim-page', async () => {
  const { mockStaffClaimPageAuthority } = await import('./staff-claim-page-authority.test-support');
  return mockStaffClaimPageAuthority(hoisted.current);
});

vi.mock('@/components/shell/session', () => ({
  getSessionSafe: async () => {
    const session = await hoisted.getSessionMock();
    hoisted.current.session = session;
    return session;
  },
  requireSessionOrRedirect: (session: unknown) => session,
}));

vi.mock('@interdomestik/domain-claims', () => ({
  ACTIONABLE_CLAIM_STATUSES: ['submitted', 'verification', 'evaluation', 'negotiation', 'court'],
  getInformationRequests: hoisted.getInformationRequestsMock,
  getStaffClaimDetail: hoisted.getStaffClaimDetailMock,
  readStaffCaseQueueAttention: hoisted.readStaffCaseQueueAttentionMock,
  readNoFeeEvidenceForAssignedStaff: hoisted.readNoFeeEvidenceMock,
}));

vi.mock('./_core', () => ({
  getPublicStatusHistoryCore: hoisted.getPublicStatusHistoryCoreMock,
}));

vi.mock('@/features/staff/claims/assignment-options', () => ({
  getStaffAssignmentOptions: hoisted.getStaffAssignmentOptionsMock,
}));

vi.mock('@/features/staff/claims/server/get-assigned-claim-documents', () => ({
  getAssignedStaffClaimDocuments: hoisted.getAssignedStaffClaimDocumentsMock,
  getRegisterPickerDocuments: hoisted.getRegisterPickerDocumentsMock,
}));

vi.mock('@/actions/messages/get.core', () => ({
  getMessagesForClaimCore: hoisted.getMessagesForClaimCoreMock,
}));

vi.mock('@/components/staff/claim-action-panel', () => ({
  ClaimActionPanel: (
    props: import('@/components/staff/claim-action-panel/types').ClaimActionPanelProps
  ) => {
    hoisted.claimActionPanelMock(props);
    return (
      <div data-testid="staff-claim-action-panel">
        {props.workspace?.afterStatus}
        {props.workspace?.afterAgreement}
      </div>
    );
  },
}));

vi.mock('@/components/messaging/messaging-panel', () => ({
  MessagingPanel: (props: unknown) => hoisted.messagingPanelMock(props as never),
}));

import StaffClaimDetailsPage from './page';

export async function renderPage(
  locale = 'en',
  searchParams?: Awaited<Parameters<typeof StaffClaimDetailsPage>[0]['searchParams']>
) {
  render(
    await StaffClaimDetailsPage({
      params: Promise.resolve({ locale, id: 'claim-1' }),
      searchParams: Promise.resolve(searchParams ?? {}),
    })
  );
}

export { hoisted };
