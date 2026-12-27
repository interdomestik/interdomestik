import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus } from '@/components/case-phase/case-phase';
import { deriveCaseCompanionNextStep } from '@interdomestik/domain-claims';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectMessageScroll } from './member-claim-detail-scroll.test-support';
import { MemberClaimDetailOpsPage } from './MemberClaimDetailOpsPage';
type MessagingMockProps = {
  allowInternal?: boolean;
  claimId: string;
  currentUser: { role: string };
  disclosure?: Parameters<
    typeof import('./member-case-messages').MemberCaseMessages
  >[0]['disclosure'];
};

// prettier-ignore
const hoisted = vi.hoisted(() => ({
  messagingPanelMock: vi.fn(({ allowInternal, claimId, currentUser, disclosure }: MessagingMockProps) => (
    <details>
      <summary>{disclosure?.label}</summary>
      <section ref={disclosure?.sectionRef} id={disclosure?.id} aria-label={disclosure?.label}
        data-testid="member-claim-detail-messaging" tabIndex={-1}>
        <div data-testid="member-claim-messaging" data-allow-internal={String(Boolean(allowInternal))}
          data-claim-id={claimId} data-role={currentUser.role} />
      </section>
    </details>
  )),
  caseCompanionNextStepCardMock: vi.fn(() => <div data-testid="member-claim-case-companion-next-step" />),
  translations: Object.fromEntries([
    'claims-tracking.status.evaluation=Evaluation|claims-tracking.status.verification=Verification',
    'claims-tracking.tracking.sla.title=SLA Status|claims-tracking.tracking.sla.running=Response timer is running.|claims-tracking.tracking.sla.incomplete=Waiting for your information before the SLA starts.|claims-tracking.tracking.sla.verification=Your case is in verification. If we need anything from you, it appears as a specific information request on this page.',
    'claims-tracking.tracking.assurance.title=Handling assurance|claims-tracking.tracking.assurance.stateLabel=SLA state|claims-tracking.tracking.assurance.latestUpdateLabel=Latest public update|claims-tracking.tracking.assurance.supportLabel=Need help?|claims-tracking.tracking.assurance.supportCta=Contact support',
    'claims-tracking.tracking.assurance.state.member_action_required=Waiting for your action|claims-tracking.tracking.assurance.state.active_handling=Response timer active',
    'claims-tracking.tracking.assurance.body.member_action_required=We need your information before the response timer can continue.|claims-tracking.tracking.assurance.body.active_handling=Your claim is in an active handling stage.',
    'claims.detail.continuity.backToCases=Back to your cases|claims.detail.continuity.backToWorkspace=Back to member workspace|claims.detail.continuity.caseLabel=Case|claims.detail.continuity.sectionNavigation=Case sections|claims.detail.continuity.progress=Progress|claims.detail.continuity.evidence=Evidence|claims.detail.continuity.history=History|claims.detail.continuity.messages=Messages',
    'claims.detail.matterAllowance.title=Matter allowance|claims.detail.matterAllowance.used=Used this year|claims.detail.matterAllowance.remaining=Remaining this year|claims.detail.matterAllowance.total=Plan allowance|claims.detail.caseDetails=Case details|claims.detail.evidence=Evidence|claims.detail.documentsEmpty=No documents uploaded yet|claims.detail.viewDocument=View document',
    'claims.detail.recoveryDecision.acceptedTitle=Accepted for staff-led recovery|claims.detail.recoveryDecision.acceptedDescription=We accepted this matter for staff-led recovery.|claims.detail.recoveryDecision.reasons.other.description=Localized safe decline',
    'claims.timeline.title=Timeline|claims.timeline.empty=No updates yet|claims.claimsPro.actions.uploadEvidence=Upload evidence|claims.claimsPro.actions.sendMessage=Send message|claims.detail.progress.title=Progress summary|claims.detail.progress.currentState=Current state|claims.detail.progress.latestUpdate=Latest update|claims.table.amount=Amount',
    'claims.memberCase.phase.assessment=Assessment|claims.memberCase.case.history=History',
    'claims.status.evaluation=Evaluation|claims.status.verification=Verification',
  ].flatMap(group => group.split('|')).map(entry => entry.split('='))) as Record<string, string>,
}));

// prettier-ignore
vi.mock('./member-case-messages', () => ({ MemberCaseMessages: (props: unknown) => hoisted.messagingPanelMock(props as never) }));
vi.mock('./CaseCompanionNextStepCard', () => ({
  CaseCompanionNextStepCard: () => hoisted.caseCompanionNextStepCardMock(),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href?.toString()} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (namespace?: string) => (key: string) => {
    const fullKey = namespace ? `${namespace}.${key}` : key;
    return hoisted.translations[fullKey] ?? fullKey;
  },
}));

type TestClaim = Parameters<typeof MemberClaimDetailOpsPage>[0]['claim'];
type TimelineItem = TestClaim['timeline'][number];
const memberUser = { id: 'member-1', name: 'Member One', image: null, role: 'member' } as const;
const testNow = new Date('2026-03-14T10:00:00.000Z');

function timelineItem(
  id: string,
  date: TimelineItem['date'],
  statusFrom: TimelineItem['statusFrom'],
  statusTo: TimelineItem['statusTo'],
  labelKey: string,
  note: string
): TimelineItem {
  return { id, date, statusFrom, statusTo, labelKey, note, isPublic: true };
}

// prettier-ignore
function buildClaim(overrides: Partial<TestClaim> = {}): TestClaim {
  return {
    id: 'claim-1', reference: 'KS-2026-000001', title: 'Test Claim', status: 'evaluation', slaPhase: 'running',
    statusLabelKey: 'claims-tracking.status.evaluation', createdAt: testNow, updatedAt: null,
    description: 'desc', amount: '0', currency: 'EUR', canShare: false,
    memberTrustSummary: {
      state: 'active_handling', titleKey: 'claims-tracking.tracking.assurance.title',
      bodyKey: 'claims-tracking.tracking.assurance.body.active_handling',
      stateLabelKey: 'claims-tracking.tracking.assurance.state.active_handling', supportHref: '/member/help',
    },
    documents: [], timeline: [],
    progressSummary: {
      currentStatusLabelKey: 'claims-tracking.status.evaluation', latestUpdateAt: testNow,
      latestUpdateLabelKey: 'claims-tracking.status.evaluation', latestUpdateNote: null,
      nextStepKey: 'claims-tracking.status.next_step.evaluation',
    },
    caseCompanionNextStep: deriveCaseCompanionNextStep({ status: 'evaluation' }), ...overrides,
    vaultConsentDisplay: overrides.vaultConsentDisplay ?? { kind: 'hidden' },
  };
}

function renderPage(overrides: Partial<TestClaim> = {}) {
  const claim = buildClaim(overrides);
  const phase = casePhaseFromStatus(claim.status);
  const phaseView = <CasePhase phase={phase} turn="office" size="memberDetail" />;
  // prettier-ignore
  render(<MemberClaimDetailOpsPage currentUser={memberUser} claim={claim} turn={{ kind: 'lifecycle' }} phase={phaseView} hasPhaseLabel={phase !== null} />);
}
function expectTestIdText(contracts: ReadonlyArray<readonly [string, string]>) {
  contracts.forEach(([id, text]) => expect(screen.getByTestId(id)).toHaveTextContent(text));
}
function expectDocumentOrder(nodes: ReadonlyArray<Element>) {
  nodes.slice(0, -1).forEach((node, index) => {
    expect(
      node.compareDocumentPosition(nodes[index + 1]) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
}
// prettier-ignore
describe('MemberClaimDetailOpsPage', () => {
  it('connects the localized header navigation to exactly four stable page targets', async () => {
    renderPage();
    const user = userEvent.setup();
    expect(screen.getByTestId('member-claim-progress-summary')).not.toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Case sections' });
    for (const link of within(nav).getAllByRole('link')) await user.click(link);
    expect(screen.getByRole('link', { name: 'Back to your cases' })).toHaveAttribute('href', '/member/claims');
    const home = document.querySelector('a[href="/member"]');
    const factsSummary = home?.closest('details')?.querySelector('summary');
    if (!factsSummary) throw new Error('Missing facts disclosure');
    await user.click(factsSummary);
    expect(screen.getByRole('link', { name: 'Back to member workspace' })).toHaveAttribute('href', '/member');
    const contracts = [
      ['member-claim-detail-progress', 'Progress', 'region'],
      ['member-claim-detail-messaging', 'Messages', 'region'],
      ['member-claim-detail-evidence', 'Evidence', 'region'],
      ['member-claim-detail-history', 'History', 'complementary'],
    ] as const;
    const targets = contracts.map(([id, name, role]) => {
      const target = screen.getByRole(role, { name });
      expect(target).toHaveAttribute('id', id);
      expect(target).toHaveAttribute('aria-label', name);
      return target;
    });
    expect(document.querySelectorAll('[id^="member-claim-detail-"]')).toHaveLength(4);
    const links = within(screen.getByRole('navigation', { name: 'Case sections' })).getAllByRole('link');
    expect(links.map(link => link.getAttribute('href'))).toEqual(contracts.map(([id]) => `#${id}`));
    links.forEach((link, index) => expect(link).toHaveAccessibleName(contracts[index][1]));
    expectDocumentOrder([targets[3], ...targets.slice(0, 3)]);
    expectDocumentOrder([targets[0], screen.getByTestId('member-claim-help-summary'), targets[1]]);
    const progress = targets[0];
    const summary = within(progress).getByTestId('member-claim-progress-summary');
    const companion = within(screen.getByTestId('member-claim-head')).getByTestId('member-claim-case-companion-next-step');
    expect(progress.children).toHaveLength(1);
    window.history.replaceState(null, '', '/');
    expect(companion.compareDocumentPosition(summary)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getAllByTestId('member-claim-case-companion-next-step')).toHaveLength(1);
  });
  it('preserves populated member case detail content and action contracts', async () => {
    const claimId = 'CASE / 2026 # 001';
    const supportHref = '/member/help?case=1';
    renderPage({
      id: claimId, reference: 'KS-2026-000777', title: 'Delayed flight recovery', status: 'evaluation',
      description: 'Flight ID 404 arrived more than four hours late.', amount: '550.00', currency: 'EUR',
      documents: [{ id: 'document-1', name: 'boarding-pass.pdf', category: 'evidence',
        createdAt: '2026-04-14T09:00:00', fileType: 'application/pdf', fileSize: 2048 }],
      timeline: [
        timelineItem('timeline-1', '2026-04-14T09:00:00', 'submitted', 'evaluation',
          'claims-tracking.status.evaluation', 'We received your documents.'),
        timelineItem('timeline-2', '2026-04-15T12:30:00', 'evaluation', 'verification',
          'claims-tracking.status.verification', 'A specialist started the evidence review.'),
      ],
      progressSummary: {
        currentStatusLabelKey: 'claims-tracking.status.evaluation',
        latestUpdateAt: '2026-04-15T12:30:00', latestUpdateLabelKey: 'claims-tracking.status.verification',
        latestUpdateNote: 'Your case moved into specialist review.',
        nextStepKey: 'claims-tracking.status.next_step.evaluation',
      },
      memberTrustSummary: {
        state: 'active_handling', titleKey: 'claims-tracking.tracking.assurance.title',
        bodyKey: 'claims-tracking.tracking.assurance.body.active_handling',
        stateLabelKey: 'claims-tracking.tracking.assurance.state.active_handling', supportHref,
      },
      recoveryDecision: { status: 'accepted', title: 'Accepted for staff-led recovery',
        description: 'We accepted this matter for staff-led recovery.', declineReasonCode: null },
      matterAllowance: { allowanceTotal: 2, consumedCount: 1, remainingCount: 1,
        windowStart: '2026-01-01T00:00:00', windowEnd: '2026-12-31T23:59:59' },
    });
    const reference = screen.getByTestId('member-claim-reference');
    expect(reference).toHaveTextContent('KS-2026-000777');
    expect(reference).not.toBeVisible();
    await userEvent.click(screen.getByText('History', { selector: 'summary' }));
    expect(reference).toBeVisible();
    expect(screen.queryByText(claimId)).not.toBeInTheDocument();
    expect(screen.queryByTestId('ops-status-badge')).not.toBeInTheDocument();
    expect(screen.queryByTestId('member-claim-current-state')).not.toBeInTheDocument();
    expectTestIdText([
      ['case-phase-current', 'Assessment'],
      ['member-claim-latest-update', 'Verification'],
      ['member-claim-latest-update-date', '04/15/2026 14:30'],
      ['member-claim-sla-status-phase', 'Response timer is running.'],
      ['member-claim-trust-sla-state', 'Response timer active'],
      ['member-claim-trust-sla-latest', '04/15/2026 14:30'],
      ['member-claim-trust-sla-body', 'Your claim is in an active handling stage.'],
      ['member-claim-matter-allowance-used', '1'], ['member-claim-matter-allowance-remaining', '1'],
      ['member-claim-matter-allowance-total', '2'],
      ['member-claim-latest-update-note', 'Your case moved into specialist review.'],
    ]);
    ['Flight ID 404 arrived more than four hours late.', '€550.00',
      'We accepted this matter for staff-led recovery.',
      'boarding-pass.pdf'].forEach(text => expect(screen.getByText(text)).toBeInTheDocument());
    expect(within(screen.getByTestId('member-claim-recovery-decision')).getByText('Accepted for staff-led recovery')).toBeInTheDocument();
    const timeline = screen.getAllByTestId('ops-timeline-item');
    expect(timeline).toHaveLength(2);
    ['We received your documents.', 'A specialist started the evidence review.'].forEach((note, index) => {
      expect(within(timeline[index]).getByText(note)).toBeInTheDocument();
    });
    expect(timeline[0].compareDocumentPosition(timeline[1])).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByTestId('member-claim-trust-sla-support-link')).toHaveAttribute('href', supportHref);
    expect(screen.getAllByTestId('ops-document-row')).toHaveLength(1);
    const evidence = document.getElementById('member-claim-detail-evidence');
    const evidenceSummary = evidence?.closest('details')?.querySelector('summary');
    if (!evidenceSummary) throw new Error('Missing evidence disclosure');
    await userEvent.click(evidenceSummary);
    const uploads = screen.getAllByRole('link', { name: 'claims.memberCase.case.addDocument' });
    expect(uploads.map(link => link.getAttribute('href'))).toEqual(
      [`/member/claims/${encodeURIComponent(claimId)}/upload`]);
    expect(hoisted.messagingPanelMock).toHaveBeenCalledWith(expect.objectContaining({
      claimId, currentUser: expect.objectContaining({ role: 'member' }),
    }));
  });
  it('hides optional content and actions for terminal claims', () => {
    renderPage({ status: 'paid' as never, slaPhase: 'not_applicable' });
    ['member-claim-recovery-decision', 'member-claim-matter-allowance',
      'member-claim-latest-update-note', 'member-claim-sla-status'].forEach(id => {
      expect(screen.queryByTestId(id)).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Send message' })).not.toBeInTheDocument();
    expect(screen.getByTestId('member-claim-detail-page').querySelectorAll('a[href$="/upload"]')).toHaveLength(1);
  });
  it('translates claim timeline status keys without using the claims namespace', async () => {
    renderPage({ timeline: [timelineItem('t1', testNow, 'submitted', 'evaluation',
      'claims-tracking.status.evaluation', 'We cannot accept this matter for staff-led recovery.')] });
    expect(screen.getAllByText('Evaluation').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByText('History', { selector: 'summary' }));
    expect(screen.getByText('Localized safe decline')).toBeVisible();
  });
  it('keeps the supplied trust copy while showing neutral verification SLA copy', async () => {
    renderPage({
      id: 'claim-2', title: 'Verification Claim', status: 'verification', slaPhase: 'incomplete',
      statusLabelKey: 'claims-tracking.status.verification', description: 'Need more documents',
      memberTrustSummary: {
        state: 'member_action_required', titleKey: 'claims-tracking.tracking.assurance.title',
        bodyKey: 'claims-tracking.tracking.assurance.body.member_action_required',
        stateLabelKey: 'claims-tracking.tracking.assurance.state.member_action_required',
        supportHref: '/member/help',
      },
    });
    expect(screen.getByTestId('member-claim-trust-sla-panel')).toBeInTheDocument();
    expect(screen.getByTestId('member-claim-sla-status')).toBeInTheDocument();
    expect(screen.getByText('SLA Status')).toBeInTheDocument();
    expect(screen.getByText('Handling assurance', { selector: 'h2' })).toBeInTheDocument();
    expectTestIdText([
      ['member-claim-sla-status-phase', 'Your case is in verification. If we need anything from you, it appears as a specific information request on this page.'],
      ['member-claim-trust-sla-state', 'Waiting for your action'],
      ['member-claim-trust-sla-body', 'We need your information before the response timer can continue.'],
    ]);
    expect(screen.getByTestId('member-claim-sla-status')).not.toHaveTextContent(
      'Waiting for your information before the SLA starts.');
    await userEvent.click(screen.getByText('Handling assurance', { selector: 'summary' }));
    expect(screen.getByRole('link', { name: /Contact support/ })).toHaveAttribute('href', '/member/help');
  });
  it('keeps the member information SLA phase copy for incomplete claims outside verification', () => {
    renderPage({ status: 'draft' as never, slaPhase: 'incomplete' });
    expectTestIdText([
      ['member-claim-sla-status-phase', 'Waiting for your information before the SLA starts.'],
    ]);
  });
  it('scrolls to the existing messaging panel when the header send message action is used', async () => {
    await expectMessageScroll(() => renderPage({
      id: 'claim-7', title: 'Message Claim', description: 'Claim details', amount: '120',
    }), false, 'smooth');
  });
  it('uses instant message scrolling while reduced motion is preferred', async () => {
    await expectMessageScroll(renderPage, true, 'auto');
  });
});
