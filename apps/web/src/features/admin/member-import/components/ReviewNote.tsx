import { ImportNotice } from '@/components/membership/member-import-card';
import { useTranslations } from 'next-intl';
import type { Note } from '../review/review-state';

/** Why the card changed. One sentence, read with the title of the card. */
export function ReviewNote({ note }: Readonly<{ note: Note }>) {
  const t = useTranslations('sponsors.memberImportReview.note');
  return (
    <ImportNotice testId={`import-review-note-${note}`}>
      <p>{t(note)}</p>
    </ImportNotice>
  );
}
