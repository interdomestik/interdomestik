import { render } from '@testing-library/react';
import { beforeEach, vi } from 'vitest';
import { buildCommercialHandlingScopeSnapshot } from '@interdomestik/domain-claims/staff-claims/commercial-handling-scope';
import enAgentClaims from '@/messages/en/agent-claims.json';
import enClaimsTracking from '@/messages/en/claims-tracking.json';
import sqAgentClaims from '@/messages/sq/agent-claims.json';
import sqClaimsTracking from '@/messages/sq/claims-tracking.json';
import { ClaimActionPanel } from './claim-action-panel';
export { ClaimActionPanel };

const routerMocks = vi.hoisted(() => ({
  refresh: vi.fn(),
}));

const actionMocks = vi.hoisted(() => ({
  locale: 'en',
  assignClaim: vi.fn().mockResolvedValue({ success: true }),
  saveRecoveryDecision: vi.fn().mockResolvedValue({ success: true }),
  saveClaimEscalationAgreement: vi.fn().mockResolvedValue({ success: true }),
  saveSuccessFeeCollection: vi.fn().mockResolvedValue({ success: true }),
  saveNoFeeEvidence: vi.fn().mockResolvedValue({ success: true }),
  updateClaimStatus: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: routerMocks.refresh,
  }),
}));

vi.mock('next-intl', () => ({
  useLocale: () => actionMocks.locale,
  useTranslations: (namespace?: string) => {
    return (key: string, values?: Record<string, string | number>) => {
      const locale = actionMocks.locale;
      const messageCatalog =
        locale === 'sq'
          ? {
              'agent-claims': sqAgentClaims['agent-claims'],
              'claims-tracking': sqClaimsTracking['claims-tracking'],
            }
          : {
              'agent-claims': enAgentClaims['agent-claims'],
              'claims-tracking': enClaimsTracking['claims-tracking'],
            };

      const path = [...(namespace ? namespace.split('.') : []), ...key.split('.')];
      const template = resolveMessage(messageCatalog, path) ?? key;

      if (!values) return template;
      return Object.entries(values).reduce(
        (result, [name, value]) => result.replace(`{${name}}`, String(value)),
        template
      );
    };
  },
}));

function resolveMessage(source: Record<string, unknown>, path: string[]): string | undefined {
  let current: unknown = source;

  for (const segment of path) {
    if (!current || typeof current !== 'object' || !(segment in current)) {
      return undefined;
    }

    current = (current as Record<string, unknown>)[segment];
  }

  return typeof current === 'string' ? current : undefined;
}

vi.mock('@/actions/staff-claims.core', () => ({
  assignClaim: actionMocks.assignClaim,
  saveRecoveryDecision: actionMocks.saveRecoveryDecision,
  saveClaimEscalationAgreement: actionMocks.saveClaimEscalationAgreement,
  saveSuccessFeeCollection: actionMocks.saveSuccessFeeCollection,
  saveNoFeeEvidence: actionMocks.saveNoFeeEvidence,
  updateClaimStatus: actionMocks.updateClaimStatus,
}));

vi.mock('@interdomestik/ui', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  Select: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />,
}));

beforeEach(() => {
  vi.clearAllMocks();
  actionMocks.locale = 'en';
  actionMocks.assignClaim.mockResolvedValue({ success: true });
  actionMocks.saveRecoveryDecision.mockResolvedValue({ success: true });
  actionMocks.saveClaimEscalationAgreement.mockResolvedValue({ success: true });
  actionMocks.saveSuccessFeeCollection.mockResolvedValue({ success: true });
  actionMocks.updateClaimStatus.mockResolvedValue({ success: true });
});

export const assignmentOptions = [
  { id: 'staff-me', label: 'Drita Gashi' },
  { id: 'staff-other', label: 'Agim Ramadani' },
] as const;
export const savedAgreement = {
  acceptedAt: '2026-03-12T00:00:00.000Z',
  claimId: 'claim-1',
  decisionNextStatus: 'negotiation' as const,
  decisionReason: 'Member accepted negotiation as the next recovery path.',
  feePercentage: 25,
  legalActionCapPercentage: 40,
  minimumFee: '25.00',
  paymentAuthorizationState: 'authorized' as const,
  signedAt: '2026-03-12T00:00:00.000Z',
  termsVersion: 'v1',
};
export const pendingRecoveryDecision = {
  status: 'pending' as const,
  decidedAt: null,
  explanation: null,
  declineReasonCode: null,
  staffLabel: 'Pending staff decision',
  memberLabel: null,
  memberDescription: null,
};
export const acceptedRecoveryDecision = {
  ...pendingRecoveryDecision,
  status: 'accepted' as const,
  explanation: 'Clear insurer path and viable monetary recovery.',
  staffLabel: 'Accepted for staff-led recovery',
  memberLabel: 'Accepted for staff-led recovery',
  memberDescription: 'We accepted this matter for staff-led recovery.',
};
const eligibleCommercialScope = buildCommercialHandlingScopeSnapshot({
  claimCategory: 'vehicle',
});
export const pendingAcceptedRecoveryPrerequisites = {
  agreementReady: false,
  canMoveForward: false,
  collectionPathReady: false,
  commercialScope: eligibleCommercialScope,
  isAcceptedRecoveryDecision: false,
};
export const readyAcceptedRecoveryPrerequisites = {
  agreementReady: true,
  canMoveForward: true,
  collectionPathReady: true,
  commercialScope: eligibleCommercialScope,
  isAcceptedRecoveryDecision: true,
};
export const missingCollectionAcceptedRecoveryPrerequisites = {
  agreementReady: true,
  canMoveForward: false,
  collectionPathReady: false,
  commercialScope: eligibleCommercialScope,
  isAcceptedRecoveryDecision: true,
};
export const blockedCommercialScopeAcceptedRecoveryPrerequisites = {
  agreementReady: true,
  canMoveForward: false,
  collectionPathReady: false,
  commercialScope: buildCommercialHandlingScopeSnapshot({
    claimCategory: 'travel',
  }),
  isAcceptedRecoveryDecision: true,
};
export const invoiceFallbackSuccessFeeCollection = {
  claimId: 'claim-1',
  collectionMethod: 'invoice' as const,
  currencyCode: 'EUR',
  deductionAllowed: false,
  feeAmount: '50.00',
  hasStoredPaymentMethod: false,
  invoiceDueAt: '2026-03-20T00:00:00.000Z',
  paymentAuthorizationState: 'authorized' as const,
  recoveredAmount: '200.00',
  resolvedAt: null,
  subscriptionId: null,
};

export function renderPanel(
  overrides: Partial<React.ComponentProps<typeof ClaimActionPanel>> = {}
) {
  render(
    <ClaimActionPanel
      acceptedRecoveryPrerequisites={pendingAcceptedRecoveryPrerequisites}
      assigneeId={null}
      assignmentOptions={assignmentOptions}
      claimId="claim-1"
      commercialAgreement={null}
      currentStatus="submitted"
      recoveryDecision={pendingRecoveryDecision}
      staffId="staff-me"
      successFeeCollection={null}
      {...overrides}
    />
  );
}

export { actionMocks };
