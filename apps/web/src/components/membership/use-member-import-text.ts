import { formatPilotDateTime, formatPilotTime } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';
import { useLocale, useTranslations } from 'next-intl';
import { IMPORT_STATUSES } from './member-import-status';

type Label = Readonly<{ kind: 'direct' | 'broker' } | { kind: 'company'; name: string }>;

/** Localized names and formats that the staff and the review screen show alike. */
export function useMemberImportText() {
  const t = useTranslations('sponsors.memberImportStaff');
  const locale = useLocale();
  return {
    target: (label: Label) =>
      label.kind === 'company'
        ? t('target.company', { name: label.name })
        : t(`target.${label.kind}`),
    instant: (value: string) => formatPilotDateTime(value, locale, '—'),
    time: (value: number) => formatPilotTime(new Date(value), '—'),
    number: (value: number) => formatNumber(value, locale) ?? String(value),
    status: (value: string) => {
      const known = IMPORT_STATUSES.find(status => status === value);
      return known ? t(`status.${known}`) : value;
    },
  };
}
