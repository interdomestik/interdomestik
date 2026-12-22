import { useMemberImportText } from '@/components/membership/use-member-import-text';
import { useTranslations } from 'next-intl';
import type { StaffSubmission } from '../staff-import-contract';
import type { Note } from '../staff-import-state';

/** Localized names and formats for the closed vocabularies of the staff import screen. */
export function useStaffImportText() {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useMemberImportText();
  return {
    ...text,
    returned: (item: StaffSubmission) =>
      t('correctionOption', {
        target: text.target(item.label),
        submitted: text.instant(item.submittedAt),
      }),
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
