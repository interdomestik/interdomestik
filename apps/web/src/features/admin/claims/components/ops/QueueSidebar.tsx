// Phase 2.8: Queue Sidebar Component
'use client';

import { Button } from '@interdomestik/ui';
import { AlertTriangle, ChevronDown, Clock, Inbox, User, Users, Zap } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { cn } from '@/lib/utils';

import type { AssigneeSummary, OperationalKPIs } from '../../types';
import { QueueItem } from './QueueItem';

interface QueueSidebarProps {
  kpis: OperationalKPIs;
  assignees: AssigneeSummary[];
  unassignedSummary?: { countOpen: number; countNeedsAction: number };
  meSummary?: { countOpen: number; countNeedsAction: number };
}

/**
 * QueueSidebar — Left pane with filter navigation.
 * Priority filters + Assigned to Me.
 * Below md the same single sidebar is shown through a closed-by-default disclosure;
 * from md up it is always visible and the toggle is hidden.
 */
export function QueueSidebar(props: QueueSidebarProps) {
  const t = useTranslations('admin.claims_page.ops_center');
  const tCommon = useTranslations('common');
  const sidebarId = useId();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      <div className="flex-shrink-0 border-b border-white/5 px-4 py-2 md:hidden">
        <Button
          type="button"
          variant="ghost"
          className="min-h-11 w-full justify-between focus-visible:ring-2 focus-visible:ring-ring"
          aria-expanded={mobileOpen}
          aria-controls={sidebarId}
          onClick={() => setMobileOpen(open => !open)}
          data-testid="queue-sidebar-toggle"
        >
          {tCommon('filter')}
          <ChevronDown
            aria-hidden="true"
            className={cn('h-4 w-4 transition-transform', mobileOpen && 'rotate-180')}
          />
        </Button>
      </div>
      <aside
        id={sidebarId}
        className={cn(
          mobileOpen ? 'block' : 'hidden',
          'max-h-[40vh] flex-shrink-0 space-y-4 overflow-y-auto overscroll-contain border-b border-white/5 px-4 py-3',
          'md:block md:max-h-none md:w-60 md:overflow-visible md:border-b-0 md:border-r md:py-4 md:pl-0 md:pr-4'
        )}
        data-testid="queue-sidebar"
      >
        {/* Priority Filters */}
        <div className="space-y-1">
          <QueueItem
            label={t('queue.all')}
            count={props.kpis.totalOpen}
            icon={Inbox}
            filterKey="priority"
            filterValue=""
            testId="queue-all"
            clearParams={['assignee']}
          />
          <QueueItem
            label={t('queue.needs_action')}
            count={props.kpis.needsAction}
            icon={Zap}
            filterKey="priority"
            filterValue="needs_action"
            testId="queue-needs-action"
            clearParams={['assignee']}
          />
          <QueueItem
            label={t('queue.sla_breach')}
            count={props.kpis.slaBreach}
            icon={Clock}
            filterKey="priority"
            filterValue="sla"
            testId="queue-sla-breach"
            clearParams={['assignee']}
          />
          <QueueItem
            label={t('queue.unassigned')}
            count={props.kpis.unassigned}
            icon={Users}
            filterKey="priority"
            filterValue="unassigned"
            testId="queue-unassigned"
            clearParams={['assignee']}
          />
          <QueueItem
            label={t('queue.stuck')}
            count={props.kpis.stuck}
            icon={AlertTriangle}
            filterKey="priority"
            filterValue="stuck"
            testId="queue-stuck"
            clearParams={['assignee']}
          />
          <QueueItem
            label={t('queue.waiting_member')}
            count={props.kpis.waitingOnMember}
            icon={User}
            filterKey="priority"
            filterValue="waiting_member"
            testId="queue-waiting-member"
            clearParams={['assignee']}
          />
        </div>

        {/* Separator */}
        <div className="border-t border-white/5" />

        <h3 className="px-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/50 mb-1">
          {t('queue.workload')}
        </h3>

        <div className="space-y-1">
          {/* Assigned to Me */}
          <QueueItem
            label={t('queue.mine')}
            count={props.meSummary?.countOpen ?? props.kpis.assignedToMe}
            icon={User}
            filterKey="assignee"
            filterValue="me"
            testId="queue-mine"
            variant="default"
            clearParams={['priority']}
          />

          {/* Unassigned Workload */}
          <QueueItem
            label={t('queue.unassigned')}
            count={props.unassignedSummary?.countOpen ?? 0}
            icon={Users}
            filterKey="assignee"
            filterValue="unassigned"
            testId="queue-assignee-unassigned"
            clearParams={['priority']}
          />
        </div>

        {props.assignees.length > 0 && (
          <>
            <div className="border-t border-white/5 my-2" />
            <div className="space-y-0.5">
              {props.assignees.slice(0, 10).map(staff => (
                <QueueItem
                  key={staff.staffId}
                  label={staff.name || t('queue.unknown_staff')}
                  count={staff.countOpen}
                  // No icon for staff list to keep it clean
                  filterKey="assignee"
                  filterValue={`staff:${staff.staffId}`}
                  testId={`queue-staff-${staff.staffId}`}
                  clearParams={['priority']}
                  rightElement={
                    staff.countNeedsAction > 0 ? (
                      <span
                        className="ml-auto text-[10px] font-bold text-amber-500 flex items-center gap-0.5"
                        title={t('queue.needs_action')}
                      >
                        <Zap className="w-2.5 h-2.5 fill-current" />
                        {staff.countNeedsAction}
                      </span>
                    ) : null
                  }
                />
              ))}
            </div>
          </>
        )}
      </aside>
    </>
  );
}
