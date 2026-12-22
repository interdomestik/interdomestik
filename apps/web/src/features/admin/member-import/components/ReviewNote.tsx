import { useTranslations } from 'next-intl';
import type { Note } from '../review/review-state';

/** Why the card changed. One sentence, read with the title of the card. */
export function ReviewNote({ note }: Readonly<{ note: Note }>) {
  const t = useTranslations('sponsors.memberImportReview.note');
  return (
    <p
      data-testid={`import-review-note-${note}`}
      className="rounded-xl border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-surface))] p-3"
    >
      {t(note)}
    </p>
  );
}
