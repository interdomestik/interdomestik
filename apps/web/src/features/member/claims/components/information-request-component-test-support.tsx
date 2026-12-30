import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { useTranslations } from 'next-intl';

const mocks = vi.hoisted(() => ({
  acknowledge: vi.fn(),
  fulfil: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('@/actions/staff-claims/information-request', () => ({
  acknowledgeClaimInformationRequestEvidence: mocks.acknowledge,
  fulfilClaimInformationRequest: mocks.fulfil,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href?.toString()} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ refresh: mocks.refresh }),
}));
const { ClaimInformationRequests: SharedRequests } = await import('./ClaimInformationRequests');
const { MemberClaimInformationRequests } = await import('./member-claim-information-requests');

export function ClaimInformationRequests({
  showConfirmation,
  ...props
}: Omit<Parameters<typeof SharedRequests>[0], 'renderMemberRequest' | 'confirmationLabel'> & {
  showConfirmation?: boolean;
}) {
  const t = useTranslations('claims.memberCase.case');
  if (props.audience === 'staff') return <SharedRequests {...props} />;
  return (
    <MemberClaimInformationRequests
      audience={props.audience}
      claimId={props.claimId}
      requests={props.requests}
      confirmationLabel={showConfirmation ? t('whatConfirmed') : undefined}
    />
  );
}
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});
beforeEach(() => vi.clearAllMocks());
export const request = {
  requestId: '12345678-1234-4234-8234-123456789012',
  requestedInformation: '<script>estimate</script>',
  explanationForMember: 'Assessment detail',
  dueAt: '2000-01-01T00:00:00.000Z',
  status: 'open' as const,
  fulfilledAt: null,
  fulfilledDocumentId: null,
  slaPosture: 'incomplete' as const,
  createdAt: '2026-09-16T10:00:00.000Z',
  evidence: [],
  progress: 'awaiting_evidence' as const,
};

export { mocks };

type Requests = Parameters<typeof ClaimInformationRequests>[0]['requests'];
const requestCases: { name: string; requests: Requests; hasUpload: boolean }[] = [
  { name: 'absent', requests: [], hasUpload: false },
  { name: 'open', requests: [request], hasUpload: true },
  {
    name: 'fulfilled',
    requests: [
      {
        ...request,
        status: 'fulfilled',
        fulfilledAt: '2026-09-18T11:00:00.000Z',
        fulfilledDocumentId: 'document-1',
        progress: 'acknowledged',
        evidence: [
          {
            documentId: 'document-1',
            documentName: 'repair-estimate.pdf',
            submittedAt: '2026-09-17T09:00:00.000Z',
            acknowledgedAt: '2026-09-17T10:00:00.000Z',
          },
        ],
      },
    ],
    hasUpload: false,
  },
];

export { requestCases };
