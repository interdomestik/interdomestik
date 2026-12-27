import type {
  CaseSummary,
  MemberPortalMembership,
  MembershipLifecycleBucket,
} from '@interdomestik/domain-member';
import type { MemberPortalCopy } from './member-portal-runtime';
import type { MemberTurnCopy, MemberTurnResult, PendingRequest } from './member-turn-region';

export const summaries = JSON.parse(
  '[{"caseKind":"accident","id":"claim-1","reference":"CLM-001","status":"submitted","documentCount":2,"nextStep":"team_review","occurredAt":"2026-08-29T10:00:00.000Z"},{"caseKind":"generic","id":"claim-2","title":"Property damage case","reference":null,"status":"draft","documentCount":0,"nextStep":"member_action","occurredAt":null}]'
) as CaseSummary[];
export const buckets =
  'none active trialing active_in_grace grace_expired scheduled_cancel canceled'.split(
    ' '
  ) as MembershipLifecycleBucket[];

const actions = Object.fromEntries(
  buckets.map(bucket => [
    bucket,
    {
      label: `Action ${bucket}`,
      warning:
        bucket.includes('grace') || bucket === 'scheduled_cancel' ? `Warning ${bucket}` : null,
    },
  ])
) as MemberPortalCopy['actions'];

export const copy: MemberPortalCopy = {
  actions,
  caseLabels: summary => ({
    nextStepValue: summary.nextStep === 'team_review' ? 'Team review' : 'Member action',
    referenceFallback: 'Reference unavailable',
    statusValue: summary.status === 'submitted' ? 'Submitted' : 'Draft',
  }),
  disclaimer: 'No outcome is promised.',
  home: {
    add_photo: 'Add the photo',
    chassis_hint: 'Make sure all letters and numbers are legible.',
    chassis_missing: 'The chassis number photo is missing.',
    check_phase: 'Under review',
    more: 'More',
    my_cases: 'My cases',
    office_assessment: 'The office is assessing the damage.',
    quick_access: 'Quick access',
    quiet: 'Nothing for you to do now',
    report_accident: 'Report an accident',
    view_progress: 'View progress',
    your_turn: 'Your turn',
    all_cases: 'All cases',
    calm_lead: 'Start even without a document',
    draft_hint: 'Sending needs a membership',
    greeting: 'Welcome, Ana',
    help_hint: 'First steps',
    help_label: 'Need help?',
    kept: 'Nothing has changed',
    membership_error: 'Membership unavailable',
    none: 'No open cases',
    open_case: 'View the case',
    open_cases: 'View your cases',
    open_membership: 'View membership',
    several: 'Open cases',
    several_hint: 'Each case shows its status',
    start_hint: 'Even without a document',
    total: 'Total',
  },
  membershipStatus: {
    periodEnded: 'Period ended',
    periodEnds: 'Current period ends',
    retry: 'Try again',
    statuses: Object.fromEntries(buckets.map(bucket => [bucket, `Status ${bucket}`])) as Record<
      MembershipLifecycleBucket,
      string
    >,
  },
  navigation: { helpNow: 'Help', membership: 'Membership' },
  regions: {
    actions: { label: 'Actions' },
    case: { error: 'Case unavailable', label: 'Case', loading: 'Loading case' },
  },
  title: 'My cases',
};

export const turnCopy: MemberTurnCopy = {
  title: 'Your turn',
  office_deadline: 'Office deadline',
  office_time_zone: 'Skopje time',
  late_upload: 'Late',
  insurer_deadline: 'Insurer deadline',
  insurer_unconfirmed: 'Unconfirmed',
  open_request: 'Open the request',
  loading: 'Checking requests',
  error: 'Requests unavailable',
};

export const NO_REQUEST: Promise<MemberTurnResult> = Promise.resolve({ ok: true, request: null });
export const FAILED_TURN: Promise<MemberTurnResult> = Promise.resolve({ ok: false });
export const request: PendingRequest = {
  claimId: 'claim-1',
  requestId: 'r',
  requestedInformation: 'Report',
  explanationForMember: 'Needed',
  dueAt: '2026-12-05T23:30:00.000Z',
  waitingClaimIds: ['claim-1'],
};
export const WITH_REQUEST: Promise<MemberTurnResult> = Promise.resolve({ ok: true, request });

/** A membership that ends in the future of every test clock. */
export const membershipOf = (
  bucket: MembershipLifecycleBucket,
  grantsNewCaseAccess: boolean,
  rest: Partial<MemberPortalMembership> = {}
): MemberPortalMembership => ({
  bucket,
  currentPeriodStart: null,
  currentPeriodEnd: new Date('2096-12-30T23:30:00.000Z'),
  grantsNewCaseAccess,
  ...rest,
});
