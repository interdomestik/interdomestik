import { render } from '@testing-library/react';
import { expect, vi } from 'vitest';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { buildCommercialHandlingScopeSnapshot } from '@interdomestik/domain-claims/staff-claims/commercial-handling-scope';

const hoisted = vi.hoisted(() => ({
  readNoFeeEvidenceMock: vi.fn(
    (
      _authority: unknown,
      _claimId: string
    ): Promise<{ reasonCode: string; documentedAt: string } | null> => Promise.resolve(null)
  ),
  locale: 'en',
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
  getStaffClaimDetailMock: vi.fn(() =>
    Promise.resolve({
      claim: {
        id: 'claim-1',
        claimNumber: 'KS-0001',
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

vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn((namespace?: string | { locale: string; namespace?: string }) =>
    Promise.resolve((key: string) => {
      const locale = hoisted.locale;
      const ns = typeof namespace === 'string' ? namespace : namespace?.namespace;
      if (typeof namespace !== 'string') expect(namespace?.locale).toBe(hoisted.locale);

      if (ns === 'claims-tracking.status') {
        const statusTranslations: Record<string, Record<string, string>> = {
          en: {
            negotiation: 'Negotiation',
          },
          sq: {
            negotiation: 'Negociim',
          },
        };

        return statusTranslations[locale]?.[key] ?? key;
      }

      const translationsByLocale: Record<string, Record<string, string>> = {
        en: {
          'details.sla_status_label': 'SLA Status',
          'details.sla_phase.running': 'Running',
          'details.sla_phase.incomplete': 'Waiting for member information',
          'details.sla_phase.not_applicable': 'Not active',
          'details.verification_guidance':
            'Case status is verification. Specific duties appear only in the information requests recorded on this case.',
          'details.branch_manager_readonly_notice':
            'Branch managers can review claim status and member context here, but assignment, messaging, and claim actions remain staff-only in the pilot.',
          'details.staff_claim.section_title': 'Claim',
          'details.staff_claim.status': 'Status',
          'details.staff_claim.updated': 'Updated',
          'details.staff_claim.submitted': 'Submitted',
          'details.staff_member.section_title': 'Member',
          'details.name': 'Name',
          'details.staff_member.membership_number': 'Membership #',
          'details.staff_matter_allowance.section_title': 'Matter allowance',
          'details.staff_matter_allowance.used_this_year': 'Used this year',
          'details.staff_matter_allowance.remaining_this_year': 'Remaining this year',
          'details.staff_matter_allowance.plan_allowance': 'Plan allowance',
          'details.staff_agent.section_title': 'Agent',
          'details.staff_note.section_title': 'Latest status note',
          'details.staff_note.empty': 'No public status notes yet.',
          'details.staff_note.history_title': 'Public status history',
          'details.messages': 'Messages',
          'details.workspace.back': 'Back to case list',
          'details.workspace.nav_label': 'Case sections',
          'details.workspace.reference_label': 'Case reference',
          'details.workspace.handling': 'Handling actions',
          'details.workspace.requests': 'Information requests',
          'details.workspace.context': 'Case context',
          'details.workspace.basis': 'Basis of the claim',
          'details.workspace.procedure': 'Claim procedure',
          'details.workspace.history': 'Status history',
        },
        sq: {
          'details.sla_status_label': 'Statusi i SLA-së',
          'details.sla_phase.running': 'Në rrjedhë',
          'details.sla_phase.incomplete': 'Në pritje të informacionit nga anëtari',
          'details.sla_phase.not_applicable': 'Jo aktiv',
          'details.verification_guidance':
            'Statusi i rastit është verifikim. Detyrat konkrete shfaqen vetëm në kërkesat për informacion të regjistruara për këtë rast.',
          'details.branch_manager_readonly_notice':
            'Menaxherët e degës mund të rishikojnë statusin e rastit dhe kontekstin e anëtarit këtu, por caktimi, mesazhet dhe veprimet mbi rastin mbeten vetëm për stafin në pilot.',
          'details.staff_claim.section_title': 'Rasti',
          'details.staff_claim.status': 'Statusi',
          'details.staff_claim.updated': 'Përditësuar',
          'details.staff_claim.submitted': 'Dorëzuar',
          'details.staff_member.section_title': 'Anëtari',
          'details.name': 'Emri',
          'details.staff_member.membership_number': 'Nr. anëtarësie',
          'details.staff_matter_allowance.section_title': 'Kuota e rastit',
          'details.staff_matter_allowance.used_this_year': 'Përdorur këtë vit',
          'details.staff_matter_allowance.remaining_this_year': 'Mbetur këtë vit',
          'details.staff_matter_allowance.plan_allowance': 'Kuota e planit',
          'details.staff_agent.section_title': 'Agjenti',
          'details.staff_note.section_title': 'Shënimi i fundit i statusit',
          'details.staff_note.empty': 'Nuk ka ende shënime publike të statusit.',
          'details.staff_note.history_title': 'Historiku publik i statusit',
          'details.messages': 'Mesazhet',
          'details.workspace.back': 'Kthehu te lista e rasteve',
          'details.workspace.nav_label': 'Seksionet e rastit',
          'details.workspace.reference_label': 'Referenca e rastit',
          'details.workspace.handling': 'Veprimet e trajtimit',
          'details.workspace.requests': 'Kërkesat për informacion',
          'details.workspace.context': 'Konteksti i rastit',
          'details.workspace.basis': 'Baza e kërkesës',
          'details.workspace.procedure': 'Procedura e kërkesës',
          'details.workspace.history': 'Historiku i statusit',
        },
      };

      return translationsByLocale[locale]?.[key] || key;
    })
  ),
  setRequestLocale: vi.fn((locale: string) => {
    hoisted.locale = locale;
  }),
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

vi.mock('@interdomestik/domain-claims', async importOriginal => ({
  // The page gates its request form on the domain's own admitted status list.
  INFORMATION_REQUEST_STATUSES: (
    await importOriginal<typeof import('@interdomestik/domain-claims')>()
  ).INFORMATION_REQUEST_STATUSES,
  getInformationRequests: hoisted.getInformationRequestsMock,
  getStaffClaimDetail: hoisted.getStaffClaimDetailMock,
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
  ClaimActionPanel: (props: unknown) => {
    hoisted.claimActionPanelMock(props);
    return <div data-testid="staff-claim-action-panel" />;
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
