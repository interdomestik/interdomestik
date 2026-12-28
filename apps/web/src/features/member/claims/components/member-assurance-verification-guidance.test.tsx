import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus } from '@/components/case-phase/case-phase';
import { memberCaseTurnStatus, resolveMemberCaseTurn } from './member-case-turn';
import { deriveCaseCompanionNextStep } from '@interdomestik/domain-claims';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
vi.unmock('next-intl');
import { deriveClaimSlaPhase } from '@/features/claims/policy';
import { buildMemberClaimTrustSummary } from '@/features/claims/tracking/memberTrustSummary';
import claimsEn from '@/messages/en/claims.json';
import trackingEn from '@/messages/en/claims-tracking.json';
import { locales } from './member-assurance-verification-guidance.fixtures';
import { MemberClaimDetailOpsPage } from './MemberClaimDetailOpsPage';
import {
  ClaimInformationRequests,
  request,
  requestCases,
} from './information-request-component-test-support';

vi.mock('@/actions/messages', () => ({
  getMessagesForClaim: vi.fn().mockResolvedValue({ success: true, messages: [] }),
  markMessagesAsRead: vi.fn(),
  sendMessage: vi.fn(),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href?.toString()} {...props}>
      {children}
    </a>
  ),
}));
// History follows the phase marks, then tasks, help and messages precede the remaining details.
const READING_ORDER_SELECTORS = [
  '#member-claim-detail-history',
  '#member-claim-detail-progress',
  '[data-testid="member-claim-help-summary"]',
  '#member-claim-detail-messaging',
  '#member-claim-detail-evidence',
];

function requiredNode(selector: string): HTMLElement {
  const node = document.querySelector<HTMLElement>(selector);
  if (!node) {
    throw new Error(`Expected the mounted member case workspace to render ${selector}`);
  }
  return node;
}

function expectDocumentOrder(nodes: ReadonlyArray<Element>) {
  nodes.slice(0, -1).forEach((node, index) => {
    expect(
      node.compareDocumentPosition(nodes[index + 1]) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
}

function expectCaseReadingOrder() {
  expectDocumentOrder(READING_ORDER_SELECTORS.map(selector => requiredNode(selector)));
}
const ASSURANCE_ROW = 'details:has([data-testid="member-claim-help-summary"]) > summary';

type TestClaim = Parameters<typeof MemberClaimDetailOpsPage>[0]['claim'];
type Requests = Parameters<typeof ClaimInformationRequests>[0]['requests'] | undefined;
// Secondary case content that must stay below the member tasks, help and messages.
const secondaryCaseContent: Partial<TestClaim> = {
  recoveryDecision: {
    status: 'accepted',
    title: 'Accepted for staff-led recovery',
    description: 'We accepted this matter for staff-led recovery.',
    declineReasonCode: null,
  },
  matterAllowance: {
    allowanceTotal: 2,
    consumedCount: 1,
    remainingCount: 1,
    windowStart: '2026-01-01T00:00:00',
    windowEnd: '2026-12-31T23:59:59',
  },
};

function claim(
  status: TestClaim['status'] = 'verification',
  overrides: Partial<TestClaim> = {}
): TestClaim {
  const id = 'claim-verify/1';
  const slaPhase = deriveClaimSlaPhase(status);
  return {
    id,
    reference: 'KS-2026-000002',
    title: 'Verification Claim',
    status,
    slaPhase,
    statusLabelKey: 'claims-tracking.status.' + status,
    createdAt: new Date('2026-03-14T10:00:00.000Z'),
    updatedAt: null,
    description: 'Synthetic test case',
    amount: '0',
    currency: 'EUR',
    canShare: false,
    memberTrustSummary: buildMemberClaimTrustSummary({ claimId: id, status, slaPhase }),
    documents: [],
    timeline: [],
    progressSummary: {
      currentStatusLabelKey: 'claims-tracking.status.' + status,
      latestUpdateAt: new Date('2026-03-14T10:00:00.000Z'),
      latestUpdateLabelKey: 'claims-tracking.status.' + status,
      latestUpdateNote: null,
      nextStepKey: 'claims-tracking.status.next_step.' + status,
    },
    caseCompanionNextStep: deriveCaseCompanionNextStep({ status }),
    vaultConsentDisplay: { kind: 'hidden' },
    ...overrides,
  };
}

const memberUser = { id: 'member-1', name: 'Member One', image: null, role: 'member' };
async function renderAssurance(
  locale: (typeof locales)[number],
  requests: Requests,
  status?: TestClaim['status'],
  overrides: Partial<TestClaim> = {}
) {
  const detail = claim(status, overrides);
  const turn = resolveMemberCaseTurn(requests === undefined ? [] : requests);
  const turnLabel = memberCaseTurnStatus(turn, detail.caseCompanionNextStep).label;
  const phase = casePhaseFromStatus(detail.status);
  const user = userEvent.setup();
  render(
    <NextIntlClientProvider
      locale={locale.locale}
      messages={{
        ...locale.tracking,
        ...locale.claims,
        ...locale.messaging,
        ...locale.notifications,
      }}
      timeZone="UTC"
    >
      <MemberClaimDetailOpsPage
        currentUser={memberUser}
        claim={detail}
        turn={turn}
        hasPhaseLabel={phase !== null}
        phase={
          <CasePhase phase={phase} size="large" turn={turnLabel === 'you' ? 'you' : 'office'} />
        }
        informationRequests={
          requests !== undefined && (
            <ClaimInformationRequests audience="member" claimId={detail.id} requests={requests} />
          )
        }
      />
    </NextIntlClientProvider>
  );
  const progressRow = requiredNode('details:has(#member-claim-detail-progress) > summary');
  expect(
    within(progressRow).getByText(locale.claims.claims.detail.continuity.progress)
  ).toBeVisible();
  await user.click(progressRow);
  await user.click(requiredNode(ASSURANCE_ROW));
}

describe('neutral mounted verification handling assurance', () => {
  it.each(
    locales.flatMap(locale => requestCases.map(requestCase => ({ ...locale, ...requestCase })))
  )('keeps real assurance copy neutral for $name requests in $locale', async locale => {
    await renderAssurance(locale, locale.requests);
    const copy = locale.tracking['claims-tracking'].tracking.assurance;
    const panel = screen.getByTestId('member-claim-trust-sla-panel');
    expect(within(panel).getByTestId('member-claim-trust-sla-state')).toHaveTextContent(
      copy.state.verification_in_progress
    );
    expect(within(panel).getByTestId('member-claim-trust-sla-body')).toHaveTextContent(
      copy.body.verification_in_progress
    );
    expect(panel).not.toHaveTextContent(copy.state.member_action_required);
    expect(panel).not.toHaveTextContent(copy.body.member_action_required);
    expect(panel).not.toHaveTextContent('verification_in_progress');
    expect(within(panel).getByTestId('member-claim-trust-sla-support-link')).toHaveAttribute(
      'href',
      '/member/help?claimId=claim-verify%2F1&source=member_claim_detail'
    );

    const slaCopy = locale.tracking['claims-tracking'].tracking.sla;
    const slaCard = screen.getByTestId('member-claim-sla-status');
    expect(within(slaCard).getByTestId('member-claim-sla-status-phase')).toHaveTextContent(
      slaCopy.verification
    );
    expect(slaCard).not.toHaveTextContent(slaCopy.incomplete);
    if (!locale.hasUpload) {
      expect(requiredNode(ASSURANCE_ROW).querySelector('[data-slot="status"]')).toBeNull();
    }

    expectCaseReadingOrder();

    const words = locale.claims.claims.memberCase;
    if (locale.name === 'absent') {
      expect(screen.queryByTestId('claim-information-requests')).not.toBeInTheDocument();
      return;
    }
    const card = within(screen.getByTestId('claim-information-request'));
    expect(card.getByTestId('information-request-status')).toHaveTextContent(
      locale.hasUpload ? words.turn.you : words.request.closed
    );
    expect(card.queryAllByRole('link', { name: words.case.addDocument })).toHaveLength(
      locale.hasUpload ? 1 : 0
    );
  });

  it.each([
    [
      '2099-01-01T00:00:00.000Z',
      'turn',
      trackingEn['claims-tracking'].tracking.assurance.state.member_action_required,
    ],
    [request.dueAt, 'attention', claimsEn.claims.memberCase.request.late],
  ])('shows the request state in the closed assurance row for %s', async (dueAt, tone, word) => {
    await renderAssurance(locales[0], [{ ...request, dueAt }]);
    const row = requiredNode(ASSURANCE_ROW);
    await userEvent.click(row);
    expect(row.parentElement).not.toHaveAttribute('open');
    expect(screen.getByTestId('member-claim-sla-status-phase')).not.toBeVisible();
    const status = within(row).getByText(word).closest('[data-slot="status"]');
    expect(status).toBeVisible();
    expect(status).toHaveAttribute('data-tone', tone);
    expect(status?.querySelector('[data-slot="status-mark"]')).toBeInTheDocument();
  });

  it('preserves actual draft member-action presentation', async () => {
    await renderAssurance(locales[0], [], 'draft');
    const copy = trackingEn['claims-tracking'].tracking.assurance;
    const panel = screen.getByTestId('member-claim-trust-sla-panel');
    expect(within(panel).getByTestId('member-claim-trust-sla-state')).toHaveTextContent(
      copy.state.member_action_required
    );
    expect(within(panel).getByTestId('member-claim-trust-sla-body')).toHaveTextContent(
      copy.body.member_action_required
    );
    // Draft carries no SLA threshold, so policy derives not_applicable and the page omits the card.
    expect(deriveClaimSlaPhase('draft')).toBe('not_applicable');
    expect(screen.queryByTestId('member-claim-sla-status')).not.toBeInTheDocument();
  });
});
describe('real member case workspace composition', () => {
  const name = claimsEn.claims.memberCase.case.whatConfirmed;
  it('shows one confirmation heading before the request list', async () => {
    await renderAssurance(locales[0], [request]);
    const list = screen.getByTestId('claim-information-requests');
    expectDocumentOrder([screen.getByRole('heading', { name }), list]);
  });
  it('leaves only the progress summary when no request block is supplied', async () => {
    await renderAssurance(locales[0], undefined);
    expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument();
    expect(requiredNode('#member-claim-detail-progress').children).toHaveLength(1);
  });
  it('reads tasks, help and messages before secondary case detail', async () => {
    await renderAssurance(locales[0], [], 'verification', secondaryCaseContent);
    const progress = requiredNode('#member-claim-detail-progress');
    const help = screen.getByTestId('member-claim-help-summary');
    expectDocumentOrder([
      screen.getByTestId('member-claim-case-companion-next-step'),
      requiredNode('#member-claim-detail-history'),
      within(progress).getByTestId('member-claim-progress-summary'),
      help,
      requiredNode('#member-claim-detail-messaging'),
      screen.getByTestId('member-claim-recovery-decision'),
      screen.getByTestId('member-claim-matter-allowance'),
      screen.getByTestId('member-claim-case-details'),
      requiredNode('#member-claim-detail-evidence'),
    ]);
    expectDocumentOrder([
      within(help).getByTestId('member-claim-sla-status'),
      within(help).getByTestId('member-claim-trust-sla-panel'),
    ]);
    expect(within(help).getByTestId('member-claim-trust-sla-support-link')).toBeVisible();
  });

  it('keeps requested information below case identity inside the progress section', async () => {
    await renderAssurance(locales[0], [request]);
    const progress = requiredNode('#member-claim-detail-progress');
    expectDocumentOrder([
      screen.getByTestId('case-phase-current'),
      within(progress).getByTestId('member-claim-progress-summary'),
      within(progress).getByTestId('claim-information-request'),
    ]);
  });
});
