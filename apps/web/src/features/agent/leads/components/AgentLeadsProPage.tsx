'use client';

import { AGENT_OFFICE_FORM } from '@/components/office/office-form';
import { OpsActionBar } from '@/components/ops/OpsActionBar';
import { OpsDrawer } from '@/components/ops/OpsDrawer';
import { OpsFiltersBar, OpsFilterTab } from '@/components/ops/OpsFiltersBar';
import { OpsQueryState } from '@/components/ops/OpsQueryState';
import { OpsStatusBadge } from '@/components/ops/OpsStatusBadge';
import { OpsTable } from '@/components/ops/OpsTable';
import { getLeadActions, toOpsStatus, type OpsActionConfig } from '@/components/ops/adapters/leads';
import { useOpsSelectionParam } from '@/components/ops/useOpsSelectionParam';
import { AgentContactsBackLink } from './agent-contacts-back-link';
import { CreateLeadDialog } from './CreateLeadDialog';
import { Button, PageHead } from '@interdomestik/ui';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { formatPilotDateTime } from '@/lib/utils/date';
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import { toast } from 'sonner';
import { convertLeadToClient, updateLeadStatus } from '../actions';
import {
  AgentLeadTimeline,
  filterAgentLeadRows,
  useAgentLeadRows,
  type AgentLeadPro,
} from './agent-lead-presentation';
import { LeadProfileDetails } from './LeadProfileDetails';
import { LeadCashPayment } from './LeadCashPayment';

const LOCALIZED_STATUSES = new Set([
  'new',
  'contacted',
  'payment_pending',
  'converted',
  'lost',
  'expired',
]);

type Props = {
  leads: AgentLeadPro[];
  paymentPending?: boolean;
  readFailed?: boolean;
  cohort?: { title: string; description: string; emptyTitle?: string };
  children?: ReactNode;
};

export function AgentLeadsProPage({
  leads,
  paymentPending,
  readFailed,
  cohort,
  children,
}: Readonly<Props>) {
  const t = useTranslations('agent.leads_pro');
  const tHome = useTranslations('agent.home');
  const locale = useLocale();
  const router = useRouter();
  const localizeLeadStatus = (status: string | null | undefined) =>
    status && LOCALIZED_STATUSES.has(status) ? t(`statuses.${status}`) : t('statuses.none');
  const actionLabels: Record<string, string> = {
    convert: t('actions.convert'),
    mark_contacted: t('actions.mark_contacted'),
    mark_lost: t('actions.mark_lost'),
  };
  const tabs: OpsFilterTab[] = [
    { id: 'all', label: t('tabs.all') },
    { id: 'new', label: t('tabs.new') },
    { id: 'contacted', label: t('tabs.in_progress') },
    { id: 'converted', label: t('tabs.clients') },
    { id: 'lost', label: t('tabs.lost') },
  ];
  const { selectedId, setSelectedId, clearSelectedId } = useOpsSelectionParam();
  const [isPending, startTransition] = useTransition();
  const [showSecondary, setShowSecondary] = useState(false);

  const [activeTab, setActiveTab] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const selectedLead = leads.find(l => l.id === selectedId);

  useEffect(() => {
    if (selectedId && leads.length > 0 && !leads.find(l => l.id === selectedId)) {
      clearSelectedId();
    }
  }, [selectedId, leads, clearSelectedId]);

  const handleRowClick = (leadId: string) => {
    setSelectedId(leadId === selectedId ? null : leadId);
  };

  const handleCloseDrawer = () => {
    clearSelectedId();
    setShowSecondary(false);
  };

  const handleAction = (id: string) => {
    if (!selectedLead) return;

    startTransition(async () => {
      try {
        if (id === 'convert') {
          const result = await convertLeadToClient(selectedLead.id);
          if (result.success) toast.success(t('toasts.converted'));
          else toast.error(result.error);
        } else if (id === 'mark_contacted') {
          await updateLeadStatus(selectedLead.id, 'contacted');
          toast.success(t('toasts.marked_contacted'));
        } else if (id === 'mark_lost') {
          await updateLeadStatus(selectedLead.id, 'lost');
          toast.success(t('toasts.marked_lost'));
        }
      } catch {
        toast.error(t('toasts.action_failed'));
      }
    });
  };

  const { primary, secondary } = getLeadActions(selectedLead);

  const mapAction = (config: OpsActionConfig) => ({
    ...config,
    label: actionLabels[config.id] ?? config.label,
    onClick: () => handleAction(config.id),
    disabled: isPending || config.disabled,
  });

  const filteredLeads = filterAgentLeadRows(leads, activeTab, searchQuery);
  const isFiltering = searchQuery.length > 0 || activeTab !== 'all';
  const listEmptyTitle = paymentPending
    ? tHome('paymentQueueEmpty')
    : (cohort?.emptyTitle ?? t('empty_title'));

  const { columns, tableRows } = useAgentLeadRows(
    filteredLeads,
    handleRowClick,
    localizeLeadStatus
  );

  return (
    <div
      {...AGENT_OFFICE_FORM}
      className="min-w-0 flex flex-col space-y-3 [overflow-wrap:anywhere]"
      data-testid="agent-leads-pro"
    >
      <AgentContactsBackLink filteredView={Boolean(paymentPending || cohort)} />
      <PageHead
        title={cohort?.title ?? (paymentPending ? tHome('waitingForPayment') : t('title'))}
        description={cohort?.description ?? (paymentPending ? undefined : t('subtitle'))}
        action={<CreateLeadDialog />}
        className={cohort ? undefined : 'max-[899.9px]:[&>p]:hidden'}
      />
      {children}

      <OpsFiltersBar
        appearance="office"
        tabs={paymentPending || cohort ? [] : tabs}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={t('search_placeholder')}
        searchInputTestId="leads-pro-search"
      />

      <div className="min-w-0">
        <OpsQueryState
          appearance="office"
          isEmpty={filteredLeads.length === 0}
          isFiltered={isFiltering}
          error={readFailed}
          emptyTestId="agent-contacts-empty"
          errorTestId="agent-contacts-failed"
          errorTitle={tHome('paymentQueueReadFailed')}
          officeEmptyTitle={isFiltering ? undefined : listEmptyTitle}
        >
          <OpsTable
            mobileCards
            rowLayout="amount-actions"
            scrollLabel={t('title')}
            containerClassName="min-w-0 max-w-full"
            columns={columns}
            rows={tableRows}
            emptyLabel={t('empty_label')}
            rowTestId="lead-row"
          />
        </OpsQueryState>
      </div>

      <OpsDrawer
        open={Boolean(selectedLead)}
        onOpenChange={open => !open && handleCloseDrawer()}
        title={selectedLead ? `${selectedLead.firstName} ${selectedLead.lastName}` : t('details')}
      >
        {selectedLead && (
          <div className="space-y-6">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm font-medium text-muted-foreground">{t('fields.status')}</p>
                <OpsStatusBadge
                  {...toOpsStatus(selectedLead.status)}
                  label={localizeLeadStatus(selectedLead.status)}
                />
              </div>
              <div className="text-right space-y-1">
                <p className="text-sm font-medium text-muted-foreground">{t('fields.created')}</p>
                <span className="text-sm" data-testid="lead-created-at">
                  {selectedLead.createdAt
                    ? formatPilotDateTime(selectedLead.createdAt, locale, '-')
                    : '-'}
                </span>
              </div>
            </div>

            <LeadProfileDetails lead={selectedLead} />

            {selectedLead.notes && (
              <div className="border-t pt-4">
                <span className="block text-sm font-medium text-muted-foreground mb-2">
                  {t('fields.notes')}
                </span>
                <p className="text-sm bg-muted/50 p-3 rounded-md">{selectedLead.notes}</p>
              </div>
            )}

            {primary && (
              <div className="border-t pt-4" data-testid="agent-lead-next-step">
                <span className="block text-sm font-medium text-muted-foreground mb-3">
                  {t('fields.next_step')}
                </span>
                <OpsActionBar
                  primary={mapAction(primary)}
                  className="pt-0 border-0 mt-0 [&>div]:flex-wrap [&_button]:min-h-11 [&_button]:h-auto [&_button]:max-w-full [&_button]:whitespace-normal"
                  align="start"
                />
              </div>
            )}

            {secondary.length > 0 && (
              <div className="border-t pt-4">
                <button
                  onClick={() => setShowSecondary(!showSecondary)}
                  className="flex min-h-11 items-center justify-between w-full text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
                >
                  {t('more_actions')}
                  {showSecondary ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
                <div
                  hidden={!showSecondary}
                  className="mt-4 animate-in slide-in-from-top-2 duration-200"
                >
                  <OpsActionBar className="pt-0 border-0 mt-0">
                    <div className="flex w-full flex-wrap gap-2 [&_button]:min-h-11 [&_button]:h-auto [&_button]:max-w-full [&_button]:whitespace-normal">
                      {secondary
                        .map(mapAction)
                        .filter(action => action.visible !== false)
                        .map(action =>
                          action.id === 'pay_cash' ? (
                            <LeadCashPayment
                              key={selectedLead.id}
                              leadId={selectedLead.id}
                              disabled={action.disabled}
                              onUpdate={() => router.refresh()}
                            />
                          ) : (
                            <Button
                              key={action.id}
                              variant={action.variant ?? 'outline'}
                              onClick={action.onClick}
                              disabled={action.disabled}
                            >
                              {action.label}
                            </Button>
                          )
                        )}
                    </div>
                  </OpsActionBar>
                </div>
              </div>
            )}

            <div className="border-t pt-4">
              <AgentLeadTimeline lead={selectedLead} />
            </div>
          </div>
        )}
      </OpsDrawer>
    </div>
  );
}
