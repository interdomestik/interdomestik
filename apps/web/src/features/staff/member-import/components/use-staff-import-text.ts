import { IMPORT_STATUSES } from '@/components/membership/member-import-status';
import { formatPilotDateTime, formatPilotTime } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';
import { useLocale, useTranslations } from 'next-intl';
import type { StaffSubmission } from '../staff-import-contract';
import type { Note } from '../staff-import-state';

/** Localized names and formats for the closed vocabularies of the staff import screen. */
export function useStaffImportText() {
  const t = useTranslations('sponsors.memberImportStaff');
  const locale = useLocale();
  const target = (label: StaffSubmission['label']) =>
    label.kind === 'company'
      ? t('target.company', { name: label.name })
      : t(`target.${label.kind}`);
  const instant = (value: string) => formatPilotDateTime(value, locale, '—');
  return {
    target,
    instant,
    time: (value: number) => formatPilotTime(new Date(value), '—'),
    number: (value: number) => formatNumber(value, locale) ?? String(value),
    returned: (item: StaffSubmission) =>
      t('correctionOption', { target: target(item.label), submitted: instant(item.submittedAt) }),
    status: (value: string) => {
      const known = IMPORT_STATUSES.find(status => status === value);
      return known ? t(`status.${known}`) : value;
    },
    /** A note as title and explanation. Result texts say "nothing submitted" only where true. */
    note: (note: Exclude<Note, 'noFile'>) => {
      switch (note) {
        case 'stale':
        case 'conflict':
        case 'refused':
        case 'unavailable':
        case 'invalid':
        case 'failed':
          return { title: t(`result.${note}.title`), text: t(`result.${note}.text`) };
        default:
          return { title: null, text: t(`note.${note}`) };
      }
    },
  };
}
