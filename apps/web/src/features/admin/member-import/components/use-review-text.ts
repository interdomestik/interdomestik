import { useMemberImportText } from '@/components/membership/use-member-import-text';
import { formatPilotDate } from '@/lib/utils/date';
import { useLocale, useTranslations } from 'next-intl';
import { REASONS } from '../review/review-contract';

/** Localized names and formats for the closed vocabularies of the review screen. */
export function useReviewText() {
  const t = useTranslations('sponsors.memberImportReview');
  const locale = useLocale();
  return {
    ...useMemberImportText(),
    day: (value: string | null) => formatPilotDate(value, locale, '—'),
    kind: (value: string | null) =>
      t(`evidence.${value === 'receipt' || value === 'invoice' ? value : 'other'}`),
    reason: (value: string) => {
      const known = REASONS.find(reason => reason === value);
      return known ? t(`reasons.${known}`) : value;
    },
  };
}
