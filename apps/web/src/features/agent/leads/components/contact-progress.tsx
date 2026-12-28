import 'server-only';

import { Link } from '@/i18n/routing';
import { formatPilotDate } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';
import { Row, RowList } from '@interdomestik/ui';
import { getTranslations } from 'next-intl/server';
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
  const title =
    filter === 'waiting'
      ? (await getTranslations({ locale, namespace: 'agent.home' }))('waitingForPayment')
      : t(labels[filter]);
  return {
    title,
    description: t('range', {
      start: formatPilotDate(start, locale, ''),
      end: formatPilotDate(end, locale, ''),
    }),
  };
}

export async function ContactProgress({
  cohorts,
  locale,
  path,
}: {
  cohorts: ReturnType<typeof getContactCohorts>;
  locale: string;
  path: string;
}) {
  const t = await getTranslations({ locale, namespace: 'agent.contactProgress' });
  const home = await getTranslations({ locale, namespace: 'agent.home' });
  const { periods, lists } = cohorts;

  function row(filter: ContactCohortFilter, label: string) {
    return (
      <Row
        title={label}
        href={`${path}?cohort=${filter}`}
        linkAs={Link}
        status={
          <strong data-testid={`contact-count-${filter}`}>
            {formatNumber(lists[filter].length, locale)}
          </strong>
        }
      />
    );
  }

  function period(key: 'current' | 'previous', members: 'currentMembers' | 'previousMembers') {
    const { start, end } = periods[key];
    const count = lists[key].length;
    return (
      <section aria-label={t(key)} className="min-w-0">
        <h3>{t(key)}</h3>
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
    <section
      className="min-w-0 rounded-panel border bg-card p-4"
      data-testid="agent-contact-progress"
    >
      <h2 className="mb-3 text-lg font-semibold">{t('title')}</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {period('current', 'currentMembers')}
        {period('previous', 'previousMembers')}
      </div>
    </section>
  );
}
