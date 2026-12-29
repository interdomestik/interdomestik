import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { vi } from 'vitest';

type StaffRow = Readonly<{ id: string; name: string | null; email: string }>;
type CardProps = Readonly<{
  allStaff: readonly StaffRow[];
  canAssign?: boolean;
  readOnly?: boolean;
}>;
type HeaderProps = Readonly<{ showAssignee: boolean; claim: { ownerName: string } }>;

const mocks = vi.hoisted(() => ({
  getOpsClaimDetail: vi.fn(),
  claimHeader: vi.fn<(props: HeaderProps) => void>(),
  nextActionsCard: vi.fn<(props: CardProps) => void>(),
  evidencePanel: vi.fn(),
  caseRegister: vi.fn(),
  messagingPanel: vi.fn<(props: { allowInternal?: boolean }) => void>(),
}));

vi.mock('@interdomestik/domain-claims/claims/inbound-upload', () => ({
  isInboundPilotCase: () => Promise.resolve(false),
  readClaimUploadPaused: () => Promise.resolve(false),
}));
vi.mock('@/components/case-phase/CasePhase', () => ({
  CasePhase: ({ phase }: { phase: string }) => <span>{phase}</span>,
}));
vi.mock('next-intl/server', () => ({ setRequestLocale: vi.fn() }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/features/admin/claims/server/getOpsClaimDetail', () => ({
  getOpsClaimDetail: mocks.getOpsClaimDetail,
}));
vi.mock('@/features/staff/claims/components/StaffClaimCaseRegister', () => ({
  caseRegister: mocks.caseRegister.mockResolvedValue(<section data-testid="office-register" />),
}));
vi.mock('./detail/ClaimDetailReadControls', () => ({
  ClaimStaffSearch: () => <div data-testid="staff-search" />,
  ClaimDetailPageLinks: () => null,
}));
vi.mock('@/features/admin/claims/components/detail/getNextActions', () => ({
  getNextActions: () => ({ primary: { type: 'assign' }, secondary: [], allowedTransitions: [] }),
}));
vi.mock('@/features/admin/claims/components/ops/ClaimHeader', () => ({
  ClaimHeader: (props: HeaderProps) => {
    mocks.claimHeader(props);
    return null;
  },
}));
vi.mock('@/features/admin/claims/components/ops/NextActionsCard', () => ({
  NextActionsCard: (props: CardProps) => {
    mocks.nextActionsCard(props);
    return <div data-testid="next-actions-card" />;
  },
}));
vi.mock('@/features/claims/communication/claim-message-summary', () => ({
  ClaimMessageSummary: () => <section data-testid="claim-message-summary" />,
}));
vi.mock('@/components/messaging/messaging-panel', () => ({
  MessagingPanel: (props: { allowInternal?: boolean }) => {
    mocks.messagingPanel(props);
    return null;
  },
}));
vi.mock('@/features/admin/claims/components/detail/ClaimOpsTimelineSection', () => ({
  ClaimOpsTimelineSection: () => null,
}));
vi.mock('@/features/admin/claims/components/ops/ClaimDescriptionCard', () => ({
  ClaimDescriptionCard: () => null,
}));
vi.mock('@/features/admin/claims/components/ops/ClaimantInfoCard', () => ({
  ClaimantInfoCard: () => null,
}));
vi.mock('@/features/admin/claims/components/ops/EvidencePanel', () => ({
  EvidencePanel: (props: unknown) => {
    mocks.evidencePanel(props);
    return null;
  },
}));

const STAFF_READ: readonly StaffRow[] = [
  { id: 'staff-1', name: 'Sara Staff', email: 'sara@example.test' },
];

function signIn(
  role: string,
  branchId: string | null = null,
  items = STAFF_READ,
  isUnassigned = false
) {
  const admin = ['admin', 'tenant_admin', 'super_admin'].includes(role);
  mocks.getOpsClaimDetail.mockResolvedValue({
    kind: 'ok',
    data: {
      id: 'claim-1',
      docs: [],
      ownerName: 'Assignee outside this page',
      status: 'submitted',
      isUnassigned,
    },
    authorized: {
      session: {
        user: { id: 'actor-1', role, name: 'Actor', image: null, tenantId: 'tenant-1', branchId },
      },
      authority: mintTestTenantAuthority('tenant-1', { userId: 'actor-1', role }),
    },
    staffPage: admin ? { items, nextCursor: 'staff-1' } : null,
    documentsNextCursor: null,
  });
}

function lastCardProps(): CardProps {
  const call = mocks.nextActionsCard.mock.lastCall;
  if (!call) throw new Error('NextActionsCard was not rendered');
  return call[0];
}

export { lastCardProps, mocks, signIn, STAFF_READ };
