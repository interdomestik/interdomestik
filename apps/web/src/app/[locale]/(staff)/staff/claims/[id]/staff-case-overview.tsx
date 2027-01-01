import { CasePhase } from '@/components/case-phase/CasePhase';
import { CASE_PHASES, casePhaseFromStatus } from '@/components/case-phase/case-phase';
import {
  ChassisPhotoArt,
  DocumentRequestArt,
  OpenCasesArt,
} from '@/components/dashboard/member-home-art';
import { OfficeNextAction } from '@/components/office/office-next-action';
import {
  SECTION_DOCUMENTS,
  SECTION_HISTORY,
  SECTION_MESSAGES,
  SECTION_PROCEDURE,
  SECTION_REQUESTS,
} from '@/features/staff/claims/components/staff-claim-workspace-view';
import { formatNumber } from '@/lib/utils/number';
import { Button } from '@interdomestik/ui';
import type {
  AssignedClaimAttention,
  PublicInformationRequest,
} from '@interdomestik/domain-claims';
import {
  Building2,
  Check,
  Clock,
  FileText,
  Flag,
  Gavel,
  Inbox,
  Minus,
  Send,
  UserRound,
  UserPlus,
} from 'lucide-react';
import type { getTranslations } from 'next-intl/server';
import { staffDeadlineSection } from '../staff-case-next-step';
import { StaffCaseTurn, type StaffCaseTranslations } from './staff-case-summary';
import styles from './staff-case-summary.module.css';

export function StaffCaseOverview({
  staff,
  isAssignedStaff,
  unassigned,
  status,
  statusLabel,
  memberName,
  attention,
  requests,
  correspondenceLabel,
  correspondenceOverdueLabel,
  assignee,
  readOnlyLabel,
  locale,
  tClaims: t,
  tEvidence,
}: Readonly<{
  staff: boolean;
  isAssignedStaff: boolean;
  unassigned: boolean;
  status: string;
  statusLabel: string;
  memberName: string;
  attention: AssignedClaimAttention | null | undefined;
  requests?: readonly PublicInformationRequest[] | null;
  correspondenceLabel: string;
  correspondenceOverdueLabel: string;
  assignee?: string | null;
  readOnlyLabel?: string;
  locale: string;
  tClaims: StaffCaseTranslations;
  tEvidence: Awaited<ReturnType<typeof getTranslations<'claims'>>>;
}>) {
  const phase = casePhaseFromStatus(status);
  const closed = phase === 'resolved' || phase === 'rejected';
  const active = phase !== null && !closed && phase !== 'draft';
  const deadline = active ? attention?.deadline : undefined;
  const overdue = Boolean(deadline && attention?.overdueFollowUpDueAt);
  const correspondenceLate = overdue && deadline?.source === 'correspondence';
  const task = active ? attention?.task : undefined;
  const memberTurn = attention?.nextActor === 'member' && active;
  const assignment = active && unassigned;
  const waitingFor =
    task === 'await'
      ? requests
          ?.find(request => request.status === 'open' && request.dueAt === deadline?.dueAt)
          ?.requestedInformation.trim()
      : undefined;
  const open = t('actions.open');
  const phaseLabel = active
    ? tEvidence(`memberCase.phase.${CASE_PHASES[phase].label}`)
    : statusLabel;
  const actions = {
    assign: {
      icon: UserPlus,
      summary: t('details.picture.assign'),
      label: t('staff_actions.assignment.assign_claim'),
      target: 'staff-case-assignment',
    },
    await: {
      icon: Inbox,
      summary:
        waitingFor && waitingFor.split(/\s+/u).length <= 10
          ? t('details.picture.waiting_for', { information: waitingFor })
          : t('staff_queue.picture.await_information'),
      label: t('details.picture.open_request'),
      target: SECTION_REQUESTS,
    },
    contact: {
      icon: Send,
      summary: t('staff_queue.picture.contact_member'),
      label: t('details.picture.open_message'),
      target: SECTION_MESSAGES,
    },
    review: {
      icon: FileText,
      summary: t('staff_queue.picture.review_evidence'),
      label: t('staff_queue.picture.open_documents'),
      target: SECTION_DOCUMENTS,
    },
    register: {
      icon: Clock,
      summary: correspondenceLate
        ? correspondenceOverdueLabel
        : t('staff_queue.picture.register_task'),
      label: correspondenceLate ? correspondenceLabel : t('details.picture.open_register'),
      target: deadline ? staffDeadlineSection(deadline.source) : SECTION_PROCEDURE,
    },
    court: {
      icon: Gavel,
      summary: t('details.picture.follow_court'),
      label: `${open} ${correspondenceLabel}`,
      target: SECTION_PROCEDURE,
    },
    status: {
      icon: Flag,
      summary: t('staff_actions.status_update.title'),
      label: t(isAssignedStaff ? 'staff_actions.status_update.save' : 'actions.view_status'),
      target: 'claim-status-select',
    },
    history: {
      icon: Flag,
      summary: t('details.picture.closed'),
      label: t('details.workspace.history'),
      target: SECTION_HISTORY,
    },
  };
  const nextActionKey = () => {
    if (closed) return 'history';
    if (assignment) return 'assign';
    return task ?? (phase === 'court' ? 'court' : 'status');
  };
  const actionKey = nextActionKey();
  const action = actions[actionKey];
  const caseState = () => {
    if (assignment) {
      return t('details.picture.unassigned');
    }
    if (overdue) {
      return t('staff_queue.picture.late');
    }
    if (memberTurn) {
      return t('details.picture.waiting');
    }
    if (phase === 'resolved') {
      return tEvidence('memberCase.phase.resolved');
    }
    return phaseLabel;
  };
  const state = caseState();
  const caseTurn = () => {
    if (closed) {
      return { label: tEvidence('memberCase.turn.closed'), icon: Check };
    }
    if (memberTurn) {
      return { label: tEvidence('informationRequests.nextActor.member'), icon: UserRound };
    }
    if (phase === 'draft' || attention === null || (active && !unassigned && !isAssignedStaff)) {
      return {
        label: phase === 'draft' ? statusLabel : t('details.picture.turn_unavailable'),
        icon: Minus,
      };
    }
    return { label: t('details.picture.office'), icon: Building2 };
  };
  const turn = caseTurn();
  const nextActionArt = () => {
    if (task === 'await') {
      return ChassisPhotoArt;
    }
    if (assignment) {
      return OpenCasesArt;
    }
    return DocumentRequestArt;
  };
  const Art = nextActionArt();
  const target = (
    <a href={`#${action.target}`} data-claim-row-jump>
      <action.icon aria-hidden="true" />
      <span>{action.label}</span>
    </a>
  );
  const nextActionTitle = () => {
    if (staff && attention === null && !closed) {
      return t('details.picture.read_failed');
    }
    if (staff || closed) {
      return action.summary;
    }
    return statusLabel;
  };
  const noDeadline = attention === null ? null : undefined;
  const turnDeadline = deadline
    ? {
        dueAt: deadline.dueAt,
        late: overdue,
        label: t(
          deadline.source === 'member_request'
            ? 'staff_queue.picture.member_deadline'
            : 'staff_queue.picture.office_deadline'
        ),
      }
    : noDeadline;
  function renderNextAction() {
    return (
      <OfficeNextAction
        className={overdue ? `${styles.hero} ${styles.late}` : styles.hero}
        testId={staff ? 'staff-case-next-action' : 'staff-case-readonly-action'}
        tone={overdue ? 'warning' : 'primary'}
      >
        <span
          className={styles.heroState}
          data-testid="staff-case-state"
          data-tone={overdue ? 'late' : undefined}
        >
          {overdue ? <Clock aria-hidden="true" /> : <action.icon aria-hidden="true" />}
          {state}
        </span>
        <div className={styles.heroContent}>
          <h2>{nextActionTitle()}</h2>
          <Art />
        </div>
        <p className={styles.member}>
          {t('details.staff_member.section_title')}: {memberName}
        </p>
        {staff && active && attention !== null && (
          <Button asChild className={styles.heroLink}>
            {target}
          </Button>
        )}
        {staff && closed && (
          <a className={styles.historyLink} href={`#${SECTION_HISTORY}`} data-claim-row-jump>
            <action.icon aria-hidden="true" />
            <span>{action.label}</span>
          </a>
        )}
        {readOnlyLabel && (
          <p className={styles.member} data-testid="staff-claim-readonly-notice">
            {readOnlyLabel}
          </p>
        )}
      </OfficeNextAction>
    );
  }

  return (
    <>
      {phase !== 'draft' && renderNextAction()}
      <StaffCaseTurn
        turn={turn}
        assignee={staff ? assignee : undefined}
        hideDeadline={active && !unassigned && !isAssignedStaff}
        deadline={turnDeadline}
        locale={locale}
        t={t}
      />
      <CasePhase
        phase={phase}
        size="large"
        turn={active ? 'you' : null}
        officePosition={(step, total) =>
          t('details.picture.phase', {
            step: formatNumber(step, locale) ?? '',
            total: formatNumber(total, locale) ?? '',
          })
        }
      />
    </>
  );
}
