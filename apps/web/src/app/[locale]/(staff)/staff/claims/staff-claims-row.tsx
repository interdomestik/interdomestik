import { ArrowRight, FileText } from 'lucide-react';
import {
  SECTION_DOCUMENTS,
  SECTION_REQUESTS,
} from '@/features/staff/claims/components/staff-claim-workspace-view';
import styles from './staff-queue-workspace.module.css';
import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus } from '@/components/case-phase/case-phase';
import { useTranslations } from 'next-intl';
import { ClaimStatusBadge } from '@/components/dashboard/claims/claim-status-badge';
import { CaseRow } from '@/components/office/case-table';
import type { StatusTone } from '@interdomestik/ui';
import { Fragment } from 'react';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { formatPilotDate } from '@/lib/utils/date';
import type { AssignedClaimAttention, StaffClaimsListItem } from '@interdomestik/domain-claims';

import { getOverdueFollowUp, StaffCaseNextStep } from './staff-case-next-step';

type Translate = (key: string, values?: Record<string, string | number>) => string;

type Props = Readonly<{
  claim: StaffClaimsListItem;
  currentStaffId: string;
  heading: 'h2' | 'h3';
  locale: string;
  picture?: boolean;
  attention: AssignedClaimAttention | null;
  tClaims: Translate;
}>;

function getAssignmentStateLabel(claim: StaffClaimsListItem, currentStaffId: string, t: Translate) {
  if (claim.staffId == null) return t('staff_queue.assignment_state.unassigned');
  if (claim.staffId === currentStaffId) return t('staff_queue.assignment_state.assigned_to_you');
  const name = claim.assigneeName || claim.assigneeEmail;
  return name
    ? t('staff_queue.assignment_state.assigned_to_named', { name })
    : t('staff_queue.assignment_state.assigned');
}

type Turn = Readonly<{ tone: StatusTone; key: 'late' | 'staff' | 'member' | 'unassigned' }>;

/** The one mark of a row. With nothing tracked on a case that has an owner, there is none. */
function rowTurn(
  claim: StaffClaimsListItem,
  attention: AssignedClaimAttention | null
): Turn | null {
  if (attention?.overdueFollowUpDueAt) return { tone: 'attention', key: 'late' };
  if (attention?.nextActor === 'staff') return { tone: 'turn', key: 'staff' };
  if (attention?.nextActor === 'member') return { tone: 'waiting', key: 'member' };
  return claim.staffId == null ? { tone: 'waiting', key: 'unassigned' } : null;
}

function StaffCaseTitle({
  claim,
  heading: Heading,
  href,
  followUpId,
  myAssignment,
}: Readonly<{
  claim: StaffClaimsListItem;
  heading: 'h2' | 'h3';
  href: string | null;
  followUpId?: string;
  myAssignment?: string;
}>) {
  const titleText = (
    <span className="min-w-0" data-testid="staff-claim-title">
      {claim.title || claim.claimNumber || claim.id}
    </span>
  );
  return (
    <>
      <Heading>
        {href === null ? (
          titleText
        ) : (
          <Link
            href={href}
            prefetch={false}
            data-testid="staff-claims-view"
            aria-describedby={followUpId}
          >
            {titleText}
          </Link>
        )}
      </Heading>
      {myAssignment && (
        <span className="sr-only" data-testid="staff-claim-assignment-state">
          {myAssignment}
        </span>
      )}
    </>
  );
}

/** Number, company and origin, only what is there. */
function caseDetail(claim: StaffClaimsListItem, tClaims: Translate) {
  const facts = [
    claim.claimNumber && (
      <span key="number" data-office-desktop="">
        <span className="sr-only">{tClaims('staff_queue.table.reference')} </span>
        <span data-testid="staff-claim-reference">{claim.claimNumber}</span>
      </span>
    ),
    claim.companyName && (
      <span key="company" data-office-desktop="">
        {claim.companyName}
      </span>
    ),
    claim.isDiasporaOrigin && (
      <span key="origin" data-office-desktop="" data-testid="staff-claim-origin-badge">
        {tClaims('staff_queue.origin_badge')}
      </span>
    ),
  ].filter(fact => typeof fact === 'object' && fact !== null);
  if (facts.length === 0) return null;
  return facts.map((fact, index) => (
    <Fragment key={fact.key}>
      {index > 0 && <span data-office-desktop=""> · </span>}
      {fact}
    </Fragment>
  ));
}

function getTurnPill(turn: Turn | null, unassigned: boolean, t: Translate) {
  if (!turn) return null;
  return {
    tone: turn.tone,
    word: t(`staff_queue.turn.${turn.key}`),
    late: turn.key === 'late',
    desktopOnly: turn.key === 'member' || turn.key === 'staff',
    testId: unassigned
      ? 'staff-claim-assignment-state'
      : turn.key === 'staff'
        ? 'staff-action-cue'
        : undefined,
  };
}

function StaffAssignment({
  claim,
  mine,
  memberTurn,
  label,
}: Readonly<{
  claim: StaffClaimsListItem;
  mine: boolean;
  memberTurn: boolean;
  label: string;
}>) {
  if (mine || claim.staffId == null) return null;
  return (
    <span
      data-office-desktop={memberTurn ? '' : undefined}
      data-testid="staff-claim-assignment-state"
    >
      {label}
    </span>
  );
}

function StaffPhase({
  claim,
  unavailable,
}: Readonly<{ claim: StaffClaimsListItem; unavailable: string }>) {
  const phase = casePhaseFromStatus(claim.status);
  if (phase) return <CasePhase phase={phase} turn={null} size="officeList" />;
  if (claim.status) return <ClaimStatusBadge status={claim.status} plain />;
  return <span>{claim.stageLabel || unavailable}</span>;
}

export function StaffClaimsRow({
  attention,
  claim,
  currentStaffId,
  heading: Heading,
  locale,
  picture,
  tClaims,
}: Props) {
  const tRole = useTranslations('common.roles');
  const tDetail = useTranslations('claims');
  const unavailable = tClaims('staff_queue.table.unavailable');
  // Staff see their queue in groups with a next step; a branch manager reads one plain list.
  const grouped = Heading === 'h3' || attention != null;
  const unassigned = claim.staffId == null;
  const mine = claim.staffId === currentStaffId;
  const turn = rowTurn(claim, attention);
  // Staff claims has only the [id] child route; an id with no addressable URL gets no link.
  const caseSegment = toLinkPathSegment(claim.id);
  const caseHref = caseSegment === null ? null : `/staff/claims/${caseSegment}`;
  const followUp = getOverdueFollowUp(attention, caseSegment, locale, tClaims);
  const memberTurn = attention?.nextActor === 'member';
  const assignment = getAssignmentStateLabel(claim, currentStaffId, tClaims);
  const closed = claim.status === 'resolved' || claim.status === 'rejected';
  const taskTarget =
    picture && mine && !closed && caseHref && attention && attention.nextActor !== 'untracked'
      ? {
          section: memberTurn ? SECTION_REQUESTS : SECTION_DOCUMENTS,
          label: tClaims(
            memberTurn ? 'staff_queue.picture.open_request' : 'staff_queue.picture.open_documents'
          ),
        }
      : null;
  return (
    <CaseRow
      testId="staff-claims-row"
      closed={closed}
      action={
        picture
          ? taskTarget && (
              <Link
                className={styles.rowAction}
                href={`${caseHref}#${taskTarget.section}`}
                prefetch={false}
                data-testid="staff-claims-task-link"
              >
                <FileText aria-hidden="true" />
                <span>{taskTarget.label}</span>
                <ArrowRight aria-hidden="true" />
              </Link>
            )
          : undefined
      }
      pill={getTurnPill(turn, unassigned, tClaims)}
      turnDetail={
        mine && !memberTurn ? (
          <span data-office-phone="">
            {attention?.nextActor === 'staff' ? tClaims('staff_queue.turn.staff') : assignment}
          </span>
        ) : (
          <StaffAssignment claim={claim} mine={mine} memberTurn={memberTurn} label={assignment} />
        )
      }
      title={
        <StaffCaseTitle
          claim={claim}
          heading={Heading}
          href={caseHref}
          followUpId={followUp?.id}
          myAssignment={mine ? assignment : undefined}
        />
      }
      step={
        grouped ? (
          <StaffCaseNextStep
            attention={attention}
            followUp={followUp}
            picture={picture && Boolean(taskTarget)}
            deadlineOwner={`${tDetail('informationRequests.dueAt')} · ${tRole(
              attention?.overdueFollowUpSource === 'case_register' ? 'staff' : 'member'
            )}`}
            unassigned={unassigned}
            tClaims={tClaims}
          />
        ) : undefined
      }
      detail={caseDetail(claim, tClaims)}
      phase={<StaffPhase claim={claim} unavailable={unavailable} />}
      member={
        <>
          <span data-office-desktop={memberTurn ? undefined : ''}>
            {claim.memberName || unavailable}
          </span>
          {claim.memberNumber && (
            <small data-office-desktop="" data-testid="staff-claim-member-number">
              #{claim.memberNumber}
            </small>
          )}
        </>
      }
      updated={formatPilotDate(claim.updatedAt, locale, unavailable)}
    />
  );
}
