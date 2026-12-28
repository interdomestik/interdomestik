import {
  acceptSupportHandoff,
  closeSupportHandoff,
  reassignSupportHandoff,
} from '@/actions/support-handoffs/lifecycle';
import { formatPilotLocalizedDate } from '@/lib/utils/date';
import type { getStaffSupportHandoffQueue } from '@interdomestik/domain-claims/support-handoffs/queue';
import { Button } from '@interdomestik/ui';
import { MessageSquareText } from 'lucide-react';
import type { getTranslations } from 'next-intl/server';
import { SupportHandoffAttentionRow } from './support-handoff-attention-row';
import { SupportHandoffClaimLink } from './support-handoff-claim-link';
import { SupportHandoffDetailPanel } from './support-handoff-detail-panel';
import { SupportHandoffFollowUpBadge } from './support-handoff-followup-badge';
import { SupportHandoffList } from './support-handoff-list';
import { SupportHandoffMemberCell } from './support-handoff-member-cell';
import { buildSupportHandoffDetailLabels } from './support-handoff-detail-labels';
import styles from './support-handoffs-workspace.module.css';

type Handoff = Awaited<ReturnType<typeof getStaffSupportHandoffQueue>>[number];
type QueueProps = Readonly<{
  attention: 'all' | 'needs_follow_up';
  locale: string;
  queue: readonly Handoff[];
  staffOptions: ReadonlyArray<{
    id: string;
    name: string | null;
    email: string;
    role: string | null;
  }>;
  t: Awaited<ReturnType<typeof getTranslations<'agent-claims.claims.support_handoffs'>>>;
  viewer: { id: string; role: string | null | undefined };
}>;

export function SupportHandoffQueue({ queue, t, ...props }: QueueProps) {
  return (
    <div
      className={`${styles.queue} rounded-lg border bg-white shadow-sm`}
      data-testid="staff-support-handoffs-queue"
    >
      <div className={styles.columnHeadings} aria-hidden="true">
        <span>{t('table.request')}</span>
        <span>{t('table.member')}</span>
        <span>{t('table.relationship')}</span>
        <span>{t('table.risk')}</span>
        <span>{t('table.owner')}</span>
        <span className="text-right">{t('table.actions')}</span>
      </div>
      <SupportHandoffList emptyLabel={t('empty')} isEmpty={queue.length === 0} label={t('title')}>
        {queue.map(handoff => (
          <SupportHandoffRow key={handoff.id} {...props} t={t} handoff={handoff} />
        ))}
      </SupportHandoffList>
    </div>
  );
}

function SupportHandoffRow({
  attention,
  handoff,
  locale,
  staffOptions,
  t,
  viewer,
}: Omit<QueueProps, 'queue'> & { handoff: Handoff }) {
  const detailLabels = buildSupportHandoffDetailLabels(t);
  return (
    <SupportHandoffAttentionRow
      handoffId={handoff.id}
      isAttentionQueue={attention === 'needs_follow_up'}
    >
      <div className={styles.request}>
        <div className="font-medium text-slate-900" data-testid="staff-support-handoff-subject">
          {handoff.subject}
        </div>
        <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">{handoff.message}</div>
        {handoff.publicResponseAt ? (
          <div
            className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-900"
            data-testid="staff-support-handoff-public-response-badge"
          >
            <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('table.public_response_sent')}</span>
          </div>
        ) : null}
        {handoff.needsFollowUp ? (
          <SupportHandoffFollowUpBadge
            collapseLabel={detailLabels.collapse}
            expandLabel={detailLabels.expand}
            label={t('table.needs_follow_up')}
          />
        ) : null}
        <SupportHandoffClaimLink
          claim={handoff.claim}
          locale={locale}
          fallbackLabel={t('table.claim_link')}
          noClaimLabel={t('table.no_claim')}
        />
      </div>
      <div>
        <span className={styles.cellLabel}>{t('table.member')}</span>
        <SupportHandoffMemberCell
          member={handoff.member}
          noMemberNumberLabel={t('table.no_member_number')}
        />
      </div>
      <div
        className="space-y-1 text-xs text-muted-foreground"
        data-testid="staff-support-handoff-relationship"
      >
        <span className={styles.cellLabel}>{t('table.relationship')}</span>
        <div>{handoff.relationship.branchName || t('table.no_branch')}</div>
        <div>{handoff.relationship.planName || t('table.no_plan')}</div>
        <div>{handoff.relationship.agentName || t('table.no_agent')}</div>
      </div>
      <div>
        <span className={styles.cellLabel}>{t('table.risk')}</span>
        <div className="inline-flex rounded-full bg-slate-100 px-2 py-1 text-xs font-medium text-slate-900">
          {t(`urgency.${handoff.urgency}`)}
        </div>
        <div className="mt-2 text-xs font-medium text-slate-700">
          {t(`trust_risk.${handoff.trustRisk}`)}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">{t(`status.${handoff.status}`)}</div>
      </div>
      <div>
        <span className={styles.cellLabel}>{t('table.owner')}</span>
        <div className="font-medium text-slate-900">
          {handoff.staffName || t('table.unassigned')}
        </div>
        <div className="text-xs text-muted-foreground">
          {formatPilotLocalizedDate(handoff.createdAt, locale, '-')}
        </div>
      </div>
      <div className={`${styles.actions} space-y-3`}>
        {viewer.role === 'staff' && handoff.status === 'open' ? (
          <form action={acceptSupportHandoff} data-testid="staff-support-handoff-accept-form">
            <input type="hidden" name="handoffId" value={handoff.id} />
            <input type="hidden" name="expectedVersion" value={handoff.lifecycleVersion} />
            <Button type="submit" size="sm" data-testid="staff-support-handoff-accept">
              {t('actions.accept')}
            </Button>
          </form>
        ) : null}
        {viewer.role === 'staff' &&
        handoff.status === 'accepted' &&
        handoff.staffId === viewer.id ? (
          <form
            action={reassignSupportHandoff}
            className="space-y-2"
            data-testid="staff-support-handoff-reassign-form"
          >
            <input type="hidden" name="handoffId" value={handoff.id} />
            <input type="hidden" name="expectedVersion" value={handoff.lifecycleVersion} />
            <select
              name="nextStaffId"
              aria-label={t('table.owner')}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
              defaultValue={handoff.staffId ?? viewer.id}
              data-testid="staff-support-handoff-reassign-staff"
            >
              {staffOptions
                .filter(staff => staff.role === 'staff')
                .map(staff => (
                  <option key={staff.id} value={staff.id}>
                    {staff.name || staff.email}
                  </option>
                ))}
            </select>
            <input
              name="reason"
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
              placeholder={t('actions.reassign_reason')}
              aria-label={t('actions.reassign_reason')}
              required
              data-testid="staff-support-handoff-reassign-reason"
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              data-testid="staff-support-handoff-reassign"
            >
              {t('actions.reassign')}
            </Button>
          </form>
        ) : null}
        {viewer.role === 'staff' &&
        handoff.status === 'accepted' &&
        handoff.staffId === viewer.id ? (
          <form
            action={closeSupportHandoff}
            className="space-y-2"
            data-testid="staff-support-handoff-close-form"
          >
            <input type="hidden" name="handoffId" value={handoff.id} />
            <input type="hidden" name="expectedVersion" value={handoff.lifecycleVersion} />
            <input
              name="reason"
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
              placeholder={t('actions.close_reason')}
              aria-label={t('actions.close_reason')}
              required
              data-testid="staff-support-handoff-close-reason"
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              data-testid="staff-support-handoff-close"
            >
              {t('actions.close')}
            </Button>
          </form>
        ) : null}
        {viewer.role === 'branch_manager' ? (
          <span
            className="text-xs font-medium text-muted-foreground"
            data-testid="staff-support-handoff-readonly"
          >
            {t('actions.readonly')}
          </span>
        ) : null}
      </div>
      <SupportHandoffDetailPanel
        canRespond={
          viewer.role === 'staff' && handoff.status === 'accepted' && handoff.staffId === viewer.id
        }
        createdAt={handoff.createdAt}
        handoffId={handoff.id}
        labels={detailLabels}
        locale={locale}
        message={handoff.message}
      />
    </SupportHandoffAttentionRow>
  );
}
