import { ShieldAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ClosedSituationGuidance } from './closed-situation-guidance';
import { PublicHelpCard, type PublicHelpContacts } from './public-help-card';
import { PublicSituationActions } from './public-situation-actions';

type PublicEntryActionsProps = Readonly<{
  contacts: PublicHelpContacts;
  publicIntakeOpen: boolean;
}>;

function EmergencyNote() {
  const t = useTranslations('hero.publicEntry');
  return (
    <p
      data-testid="public-entry-emergency"
      className="mt-3 flex items-start gap-[10px] rounded-2xl bg-[hsl(var(--warning-surface))] px-[16px] py-3 forced-colors:border"
    >
      <ShieldAlert
        aria-hidden="true"
        className="mt-[0.1em] h-[20px] w-[20px] shrink-0 text-warning-soft-foreground"
      />
      <span className="min-w-0">{t('emergency')}</span>
    </p>
  );
}

export function PublicEntryActions({ contacts, publicIntakeOpen }: PublicEntryActionsProps) {
  return (
    <>
      <PublicSituationActions publicIntakeOpen={publicIntakeOpen} />
      <EmergencyNote />
      {publicIntakeOpen ? null : <ClosedSituationGuidance />}
      <PublicHelpCard contacts={contacts} />
    </>
  );
}
