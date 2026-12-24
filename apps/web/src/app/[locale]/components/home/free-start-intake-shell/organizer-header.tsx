import type { FreeStartCopy } from './types';

export function OrganizerHeader({ t }: Readonly<{ t: FreeStartCopy }>) {
  return (
    <header className="max-w-[40rem] space-y-1">
      <h2>{t('title')}</h2>
      <p className="text-muted-foreground">{t('subtitle')}</p>
    </header>
  );
}
