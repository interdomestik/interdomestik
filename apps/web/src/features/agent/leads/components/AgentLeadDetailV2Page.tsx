import {
  AgentLeadDetailsAccessDeniedError,
  getAgentLeadDetailsCore,
} from '@/app/[locale]/(agent)/agent/leads/[id]/_core';
import { ActivityFeed } from '@/components/crm/activity-feed';
import { LogActivityDialog } from '@/components/crm/log-activity-dialog';
import type { AppLocale } from '@/i18n/locales';
import { Link, redirect } from '@/i18n/routing';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { createCrmLeadActivityRepository } from '@/adapters/crm/lead-activity-repository';
import { listCrmLeadFollowUpTasksForLead } from '@/adapters/crm/lead-follow-up-repository';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import type { CrmActorContext } from '@interdomestik/domain-crm/context';
import { getAgentCrmLeadActivities } from '@interdomestik/domain-crm/lead-activities';
import { deriveCrmLeadNextAction } from '@interdomestik/domain-crm/leads/follow-up';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { AgentLeadFollowUpCard } from './agent-lead-follow-up-card';
import { localizeLeadStage } from './localize-lead-stage';

export type LeadDetailTranslator = Awaited<ReturnType<typeof getTranslations>>;

function localizeLeadType(type: string | null | undefined, t: LeadDetailTranslator) {
  switch (type) {
    case 'individual':
      return t('types.individual');
    case 'business':
      return t('types.business');
    default:
      return type || t('emptyValue');
  }
}

function localizeDealStatus(status: string | null | undefined, t: LeadDetailTranslator) {
  switch (status) {
    case 'open':
      return t('dealStatuses.open');
    case 'won':
    case 'closed_won':
      return t('dealStatuses.won');
    case 'lost':
    case 'closed_lost':
      return t('dealStatuses.lost');
    default:
      return t('dealStatuses.unknown');
  }
}

function formatDealValue(valueCents: number | null | undefined, locale: AppLocale) {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EUR',
  }).format((valueCents ?? 0) / 100);
}

export async function AgentLeadDetailV2Page({
  id,
  locale,
  from,
}: Readonly<{ id: string; locale: AppLocale; from?: string | string[] }>) {
  setRequestLocale(locale);
  const t = await getTranslations('agent.leads_page');
  const tCommon = await getTranslations('common');
  let backHref = '/agent/leads';
  if (from === 'home') backHref = '/agent#agent-more-list';
  if (from === 'crm') backHref = '/agent/crm';
  const authorized = await authorizeSessionTenant(await headers());

  if (!authorized) {
    redirect({ href: '/login', locale });
    return null;
  }

  const { session, authority } = authorized;
  const { tenantId } = readTenantAuthority(authority);
  const agentId = session.user.id;
  const role = session.user.role;
  const branchId = session.user.branchId ?? null;

  if (role !== 'agent' || !branchId) {
    notFound();
  }

  const actor = {
    actorId: agentId,
    role,
    scope: {
      agentId,
      branchId,
    },
    tenantId,
  } satisfies CrmActorContext;

  let leadResult;
  try {
    leadResult = await getAgentLeadDetailsCore({
      actor,
      authority,
      leadId: id,
    });
  } catch (error) {
    if (error instanceof AgentLeadDetailsAccessDeniedError) {
      notFound();
    }
    throw error;
  }

  if (leadResult.kind === 'not_found') notFound();

  const activityResult = await getAgentCrmLeadActivities(
    {
      actor,
      leadId: id,
    },
    createCrmLeadActivityRepository(authority)
  );

  if (!activityResult.success) notFound();

  const lead = leadResult.lead;
  const deals = leadResult.deals;
  const activities = activityResult.activities;
  const taskBackedFollowUps = await listCrmLeadFollowUpTasksForLead({
    actor,
    authority,
    leadId: id,
  });
  const nextAction = deriveCrmLeadNextAction({
    activities: [...taskBackedFollowUps, ...activities],
    lead: { id: lead.id, tenantId: lead.tenantId },
    now: new Date().toISOString(),
  });

  return (
    <div className="space-y-6" data-lead-id={id} data-testid="agent-lead-detail-ready">
      <div className="flex items-center justify-between">
        <div>
          <Button variant="ghost" size="sm" asChild className="mb-2 pl-0 hover:bg-transparent">
            <Link href={backHref}>
              {backHref === '/agent/leads' ? t('backToLeads') : tCommon('back')}
            </Link>
          </Button>
          <h1 className="text-3xl font-bold tracking-tight">
            {lead.fullName || lead.companyName || t('detailTitleFallback')}
          </h1>
          <div className="flex items-center gap-2 mt-2">
            <span className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold border-transparent bg-primary/10 text-primary">
              {localizeLeadStage(lead.stage, t)}
            </span>
            <span className="text-sm text-muted-foreground">
              {t('sourceLabel')}: {lead.source || t('emptyValue')}
            </span>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled
            aria-disabled="true"
            data-testid="agent-lead-create-deal-unavailable"
          >
            {t('actions.createDealUnavailable')}
          </Button>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('detail.contactInformation')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div className="text-muted-foreground">{t('detail.type')}</div>
                <div className="font-medium">{localizeLeadType(lead.type, t)}</div>

                <div className="text-muted-foreground">{t('detail.email')}</div>
                <div className="font-medium">{lead.email || t('emptyValue')}</div>

                <div className="text-muted-foreground">{t('detail.phone')}</div>
                <div className="font-medium">{lead.phone || t('emptyValue')}</div>

                <div className="text-muted-foreground">{t('detail.company')}</div>
                <div className="font-medium">{lead.companyName || t('emptyValue')}</div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('deals.title')}</CardTitle>
            </CardHeader>
            <CardContent>
              {deals.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('deals.empty')}</p>
              ) : (
                <div className="space-y-4">
                  {deals.map(deal => (
                    <div
                      key={deal.id}
                      className="flex items-center justify-between border-b pb-4 last:border-0 last:pb-0"
                    >
                      <div>
                        <p className="font-medium text-sm">{t('deals.membershipPlan')}</p>
                        <p className="text-xs text-muted-foreground">
                          {localizeDealStatus(deal.status, t)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-medium text-sm">
                          {formatDealValue(deal.valueCents, locale)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {deal.closedAt
                            ? new Date(deal.closedAt).toLocaleDateString(locale)
                            : t('dealStatuses.open')}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <AgentLeadFollowUpCard id={id} locale={locale} nextAction={nextAction} t={t} />

          <Card className="h-full flex flex-col">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>{t('activityHistory')}</CardTitle>
              <LogActivityDialog entityId={id} entityType="lead" />
            </CardHeader>
            <CardContent className="px-0 flex-1">
              <ActivityFeed activities={activities} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
