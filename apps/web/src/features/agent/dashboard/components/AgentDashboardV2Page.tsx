import { getActionContext } from '@/actions/commissions/context';
import { getAgentRenewals, getAgentUsersCore } from '@/actions/agent-users/get';
import { LogActivityDialog } from '@/components/crm/log-activity-dialog';
import { canOpenAgentClientDetail } from '@/features/agent/clients/client-detail-access';
import { CreateLeadDialog } from '@/features/agent/leads/components/CreateLeadDialog';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { isMember } from '@/lib/roles';
import { formatNumber } from '@/lib/utils/number';
import { ensureTenantId } from '@interdomestik/shared-auth';
import { Button, PageHead, Row, RowList } from '@interdomestik/ui';
import { ArrowRight, CalendarDays, Clock, Eye, UsersRound } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';
import type { ComponentProps } from 'react';

import { getAgentPendingLeadCount, readAgentHomeContacts } from './agent-dashboard-v2-reads';
import {
  AgentHomeDisclosure,
  AgentHomeMembersList,
  AgentHomeReadError,
  AgentMemberArt,
  AgentPhoneArt,
} from './agent-home-parts';
import { AgentHomeTools } from './agent-home-tools';
import styles from './agent-home.module.css';

function CommissionAmountsLink(props: Readonly<ComponentProps<typeof Link>>) {
  return <Link {...props} prefetch={false} />;
}

function renderPendingPaymentCount(pending: PromiseSettledResult<number | null>, locale: string) {
  return pending.status === 'fulfilled' && pending.value !== null ? (
    <strong>{formatNumber(pending.value, locale)}</strong>
  ) : undefined;
}

export async function AgentDashboardV2Page({
  locale,
  tier = 'standard',
}: {
  locale: string;
  tier?: string;
}) {
  setRequestLocale(locale);

  const t = await getTranslations('agent');
  const tNav = await getTranslations('nav');
  const tDock = await getTranslations('dashboard.member_assistance.bottomNav');
  const tMembers = await getTranslations('agent-members.members.table');
  const tRenewals = await getTranslations('agent.renewals');
  const { session, authority } = await getActionContext();
  if (!session?.user || !authority) redirect('/auth/login');
  ensureTenantId(session);

  const isAgent = canOpenAgentClientDetail(session.user.role);
  const isPro = ['pro', 'office'].includes(tier);
  const branchId = session.user.branchId;
  const canUseContacts = isAgent && isPro && Boolean(branchId?.trim());
  const hasAgentBranch = isAgent && Boolean(branchId?.trim());
  const [[contacts, roster, pending, renewals], tools] = await Promise.all([
    Promise.allSettled([
      canUseContacts && branchId
        ? readAgentHomeContacts({ agentId: session.user.id, authority, branchId })
        : Promise.resolve(null),
      // The list permits wider access for admins. The home preview is only the agent's own members.
      isAgent ? getAgentUsersCore({ session, authority }) : Promise.resolve(null),
      hasAgentBranch ? getAgentPendingLeadCount({ session, authority }) : Promise.resolve(null),
      hasAgentBranch
        ? getAgentRenewals({ session, authority }).then(rows => rows.length)
        : Promise.resolve(null),
    ] as const),
    AgentHomeTools({ session, authority, locale, isPro, isAgent }),
  ]);
  const readError =
    contacts.status === 'rejected' || roster.status === 'rejected'
      ? await AgentHomeReadError({ locale })
      : null;

  if (pending.status === 'rejected') {
    console.error('Agent payment count read failed', pending.reason);
  }

  const contact = contacts.status === 'fulfilled' ? contacts.value?.contact : null;
  const contactName = contact?.name || t('leads_page.detailTitleFallback');
  const isEmpty =
    contacts.status === 'fulfilled' && contacts.value?.hasContacts === false && !contact;
  const members =
    roster.status === 'fulfilled' && roster.value
      ? roster.value.filter(person => isMember(person.role))
      : null;

  return (
    <div className={styles.home} data-testid="agent-home-view">
      <PageHead title={t('home.title')} />
      <div className={styles.grid} data-contacts={canUseContacts}>
        <div className={styles.column} hidden={!canUseContacts}>
          {canUseContacts && (
            <section className={styles.hero} data-testid="agent-home-add">
              <div className={styles.artRow}>
                <div className={styles.heroCopy}>
                  <h2 className="text-xl">{t('home.registration.title')}</h2>
                  <p className={styles.heroIntro}>{t('home.registration.intro')}</p>
                </div>
                <AgentMemberArt />
              </div>
              <CreateLeadDialog registration />
            </section>
          )}
          {contact && (
            <section
              className={styles.hero}
              id="agent-today-contact"
              data-testid="agent-home-selected-contact"
            >
              <p>{t('home.selectedContact')}</p>
              <div className={styles.artRow}>
                <h2 className="text-xl">{contactName}</h2>
                <AgentPhoneArt />
              </div>
              {contact.kind === 'crm' ? (
                <LogActivityDialog
                  entityId={contact.leadId}
                  entityName={contactName}
                  entityType="lead"
                  homeTriggerLabel={t('home.logConversation')}
                />
              ) : (
                <Button
                  asChild
                  className="h-auto min-h-[51px] w-full gap-2.5 whitespace-normal py-2 text-base font-semibold"
                >
                  <Link
                    href={{
                      pathname: '/agent/leads',
                      query: { selected: contact.leadId, from: 'home' },
                    }}
                  >
                    {t('followUps.openLead')}
                    <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                  </Link>
                </Button>
              )}
            </section>
          )}
          {contacts.status === 'rejected' && readError}
          {canUseContacts && !contact && !isEmpty && contacts.status === 'fulfilled' && (
            <Button asChild variant="outline" className="min-h-11 whitespace-normal">
              <Link href="/agent/leads">{tNav('agentLeads')}</Link>
            </Button>
          )}
        </div>
        <div className={styles.column}>
          {hasAgentBranch && (
            <section
              className={`${styles.compactRows} min-w-0 rounded-panel border bg-card px-4 py-3`}
              data-wp18-theme="agent"
            >
              <h2 className="mb-1">{t('home.today')}</h2>
              <div data-testid="agent-home-payment-queue">
                <RowList>
                  <Row
                    title={t('home.waitingForPayment')}
                    icon={<Clock className={styles.paymentIcon} />}
                    href="/agent/leads?status=payment_pending"
                    linkAs={Link}
                    status={renderPendingPaymentCount(pending, locale)}
                  />
                </RowList>
                {pending.status === 'rejected' && (
                  <p role="alert">{t('home.paymentQueueReadFailed')}</p>
                )}
              </div>
              <RowList className="border-t" data-testid="agent-home-renewals">
                {renewals.status === 'fulfilled' && renewals.value !== null && (
                  <Row
                    title={t('home.renewals')}
                    icon={<CalendarDays />}
                    href="/agent/clients?filter=renewals"
                    linkAs={Link}
                    status={
                      <strong data-testid="agent-renewal-count">
                        {formatNumber(renewals.value, locale)}
                      </strong>
                    }
                  />
                )}
                {renewals.status === 'rejected' && (
                  <Row
                    title={t('home.renewals')}
                    icon={<CalendarDays />}
                    detail={<span role="alert">{tRenewals('readFailed')}</span>}
                  />
                )}
              </RowList>
            </section>
          )}
          {isAgent && (
            <section
              className={`${styles.compactRows} flex min-w-0 flex-wrap items-center justify-between gap-x-3 rounded-panel border bg-card px-4 py-2`}
              data-testid="agent-home-commissions"
              data-wp18-theme="agent"
            >
              <h2>{t('commissions.title')}</h2>
              <RowList className="min-w-0 max-w-full text-primary">
                <Row
                  title={t('home.showAmounts')}
                  icon={<Eye />}
                  href="/agent/commissions?view=amounts"
                  linkAs={CommissionAmountsLink}
                />
              </RowList>
            </section>
          )}
          {roster.status === 'rejected' && readError}
          {members && (
            <AgentHomeDisclosure
              count={formatNumber(members.length, locale) ?? undefined}
              icon={UsersRound}
              label={t('home.myMembers')}
              testId="agent-home-members"
            >
              <AgentHomeMembersList
                members={members.slice(0, 3).map(member => {
                  const segment = toLinkPathSegment(member.id, ['new']);
                  return {
                    id: member.id,
                    name: member.name,
                    href: segment ? `/agent/clients/${segment}?from=home` : undefined,
                  };
                })}
                emptyLabel={tMembers('no_users')}
                listLabel={t('dashboardV2.viewAllClients')}
              />
            </AgentHomeDisclosure>
          )}
          <AgentHomeDisclosure label={tDock('more')} testId="agent-home-more">
            {contact?.kind === 'crm' && (
              <RowList id="agent-more-list">
                <Row
                  title={t('followUps.openLead')}
                  href={`/agent/leads/${encodeURIComponent(contact.leadId)}?from=home`}
                  linkAs={Link}
                />
              </RowList>
            )}
            {tools}
          </AgentHomeDisclosure>
        </div>
      </div>
    </div>
  );
}
