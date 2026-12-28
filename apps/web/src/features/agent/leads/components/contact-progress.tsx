import 'server-only';

import { Link } from '@/i18n/routing';
import { formatPilotDate } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';
import { Row, RowList } from '@interdomestik/ui';
import { getTranslations } from 'next-intl/server';
import { AgentHomeDisclosure } from '../../dashboard/components/agent-home-parts';
import type { ContactCohortFilter, getContactCohorts } from '../contact-cohorts';

const labels = {
  current: 'contacts',
  currentMembers: 'becameMembers',
  previous: 'contacts',
  previousMembers: 'becameMembers',
  closed: 'closed',
} as const;

export async function contactCohortHeading(
  filter: ContactCohortFilter,
  { start, end }: { start: string; end: string },
  locale: string
) {
  const t = await getTranslations({ locale, namespace: 'agent.contactProgress' });
  const description = t('range', {
    start: formatPilotDate(start, locale, ''),
    end: formatPilotDate(end, locale, ''),
  });
  if (filter === 'waiting') {
    const home = await getTranslations({ locale, namespace: 'agent.home' });
    return { title: home('waitingForPayment'), description, emptyTitle: home('paymentQueueEmpty') };
  }
  return { title: t(labels[filter]), description };
}

export async function ContactProgress({
  cohorts,
  locale,
  path,
}: Readonly<{
  cohorts: ReturnType<typeof getContactCohorts>;
  locale: string;
  path: string;
}>) {
  const { periods, lists } = cohorts;
  const currentCount = lists.current.length;
  if (currentCount === 0 && lists.previous.length === 0) return null;

  const t = await getTranslations({ locale, namespace: 'agent.contactProgress' });
  const home = await getTranslations({ locale, namespace: 'agent.home' });

  function row(filter: ContactCohortFilter, label: string) {
    const count = lists[filter].length;
    return (
      <Row
        title={label}
        href={count > 0 ? `${path}?cohort=${filter}` : undefined}
        linkAs={Link}
        status={
          <strong data-testid={`contact-count-${filter}`}>{formatNumber(count, locale)}</strong>
        }
      />
    );
  }

  function period(key: 'current' | 'previous', members: 'currentMembers' | 'previousMembers') {
    const { start, end } = periods[key];
    const count = lists[key].length;
    return (
      <section aria-label={t(key)} className="min-w-0">
        <h2>{t(key)}</h2>
        <p className="text-sm text-muted-foreground">
          {t('range', {
            start: formatPilotDate(start, locale, ''),
            end: formatPilotDate(end, locale, ''),
          })}
        </p>
        <RowList>
          {row(key, t(labels[key]))}
          {row(members, t(labels[members]))}
          {key === 'current' && row('waiting', home('waitingForPayment'))}
          {key === 'current' && row('closed', t(labels.closed))}
        </RowList>
        {count > 0 && (
          <p className="text-sm text-muted-foreground" data-testid={`contact-rate-${key}`}>
            {t('rate', {
              value:
                formatNumber(lists[members].length / count, locale, {
                  style: 'percent',
                  maximumFractionDigits: 0,
                }) ?? '',
            })}
          </p>
        )}
      </section>
    );
  }

  return (
    <AgentHomeDisclosure
      label={t('title')}
      description={
        currentCount > 0
          ? t('summary', {
              members: formatNumber(lists.currentMembers.length, locale) ?? '',
              contacts: formatNumber(currentCount, locale) ?? '',
            })
          : undefined
      }
      testId="agent-contact-progress"
    >
      <div className="grid gap-4 md:grid-cols-2">
        {period('current', 'currentMembers')}
        {period('previous', 'previousMembers')}
      </div>
    </AgentHomeDisclosure>
  );
}
