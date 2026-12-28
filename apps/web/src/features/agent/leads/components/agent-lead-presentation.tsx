'use client';

import { Status, type StatusTone } from '@interdomestik/ui';
import { OpsTimeline } from '@/components/ops/OpsTimeline';
import { toOpsStatus, toOpsTimelineEvents } from '@/components/ops/adapters/leads';
import { ChevronRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { formatPilotDate } from '@/lib/utils/date';

export type AgentLeadPro = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  source?: string | null;
  status?: string | null;
  branchId?: string | null;
  branch?: { name?: string | null } | null;
  leadKind?: string | null;
  companyName?: string | null;
  teamSize?: string | null;
  notes?: string | null;
  createdAt?: string | Date | null;
  updatedAt?: string | Date | null;
};

const leadTones: Record<ReturnType<typeof toOpsStatus>['variant'], StatusTone> = {
  neutral: 'waiting',
  info: 'turn',
  warning: 'attention',
  success: 'done',
  danger: 'failed',
};

export function useAgentLeadRows(
  leads: AgentLeadPro[],
  onSelect: (id: string) => void,
  localizeLeadStatus: (status: string | null | undefined) => string
) {
  const t = useTranslations('agent.leads_pro');
  const locale = useLocale();
  const columns = [
    { key: 'lead', header: t('columns.lead') },
    { key: 'status', header: t('columns.status') },
    { key: 'details', header: t('columns.details') },
    { key: 'meta', header: t('columns.meta') },
  ];
  const tableRows = leads.map(lead => {
    const name = [lead.firstName, lead.lastName].filter(Boolean).join(' ');
    const status = (
      <Status tone={leadTones[toOpsStatus(lead.status).variant]} data-testid="ops-status-badge">
        {localizeLeadStatus(lead.status)}
      </Status>
    );

    return {
      id: lead.id,
      mobileSummary: (
        <span className="grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-start gap-1 [&>[data-slot=status]]:whitespace-normal [&>[data-slot=status]>span:last-child]:min-w-0 [&>[data-slot=status]>span:last-child]:[overflow-wrap:anywhere]">
          <span className="flex w-full min-w-0 items-start justify-between gap-2 font-semibold">
            <span className="min-w-0">{name || lead.email || t('details')}</span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-primary" />
          </span>
          {status}
          {lead.phone && (
            <span className="text-muted-foreground">
              <span className="sr-only">{t('fields.phone')} </span>
              {lead.phone}
            </span>
          )}
        </span>
      ),
      cells: [
        <div key="lead" className="flex flex-col py-1">
          <span className="font-medium text-foreground">
            {lead.firstName} {lead.lastName}
          </span>
          <span className="text-sm text-muted-foreground">{lead.email}</span>
        </div>,
        <div key="status">{status}</div>,
        <div key="details" className="flex flex-col text-sm">
          <span>{lead.phone || '-'}</span>
          <span className="text-xs text-muted-foreground">
            {lead.branch?.name || lead.branchId || ''}
          </span>
        </div>,
        <div key="meta" className="flex flex-col text-sm text-muted-foreground">
          <span>{lead.createdAt ? formatPilotDate(lead.createdAt, locale, '-') : '-'}</span>
          <span className="text-xs">
            {/* Abstracting "Last Touch" as updated at for now */}
            {lead.updatedAt
              ? `${t('fields.updated')} ${formatPilotDate(lead.updatedAt, locale, '-')}`
              : ''}
          </span>
        </div>,
      ],
      onClick: () => onSelect(lead.id),
      testId: `lead-row-${lead.id}`,
    };
  });

  return { columns, tableRows };
}

export function AgentLeadTimeline({ lead }: Readonly<{ lead: AgentLeadPro }>) {
  const t = useTranslations('agent.leads_pro');
  return (
    <OpsTimeline
      title={t('timeline.title')}
      events={toOpsTimelineEvents(lead).map(event => {
        if (event.id.endsWith('-created')) {
          return {
            ...event,
            title: t('timeline.events.created.title'),
            description: `${t('timeline.events.created.source_prefix')} ${
              lead.source || t('timeline.events.created.unknown_source')
            }`,
          };
        }

        if (event.id.endsWith('-converted')) {
          return {
            ...event,
            title: t('timeline.events.converted.title'),
            description: t('timeline.events.converted.description'),
          };
        }

        return event;
      })}
      emptyLabel={t('timeline.empty')}
    />
  );
}
export function filterAgentLeadRows(leads: AgentLeadPro[], activeTab: string, searchQuery: string) {
  const query = searchQuery.toLowerCase();
  return leads.filter(lead => {
    if (activeTab === 'new' && lead.status !== 'new') return false;
    if (activeTab === 'contacted' && !['contacted', 'payment_pending'].includes(lead.status ?? ''))
      return false;
    if (activeTab === 'converted' && lead.status !== 'converted') return false;
    if (activeTab === 'lost' && lead.status !== 'lost') return false;

    return (
      !query ||
      lead.firstName?.toLowerCase().includes(query) ||
      lead.lastName?.toLowerCase().includes(query) ||
      lead.email?.toLowerCase().includes(query) ||
      lead.phone?.includes(query)
    );
  });
}
