import type { RosterView } from '@interdomestik/domain-membership-billing/sponsors/roster-view';
import { MAX_UPLOAD_ROWS } from '@interdomestik/domain-membership-billing/sponsors/roster-upload';
import { getTranslations } from 'next-intl/server';
import { ActionForm } from './action-form';

export async function SponsorRoster({
  roster,
  uploadEnabled,
  locale,
}: Readonly<{
  roster: RosterView;
  uploadEnabled: boolean;
  locale: string;
}>): Promise<React.JSX.Element> {
  const t = await getTranslations({ locale, namespace: 'sponsors' });
  const target = { sponsorId: roster.sponsorId, termId: roster.term.termId };
  let uploadControl: React.ReactNode;
  if (!uploadEnabled) {
    uploadControl = <output className="block">{t('uploadDark')}</output>;
  } else if (!roster.term.effective) {
    uploadControl = <p>{t('approvalRequired')}</p>;
  } else {
    uploadControl = (
      <ActionForm operation="uploadRoster" target={target}>
        <p>{t('csvHelp', { max: MAX_UPLOAD_ROWS })}</p>
        <label className="block space-y-2">
          <span>{t('fields.csv')}</span>
          <input
            className="block w-full max-w-full"
            type="file"
            name="csv"
            accept=".csv,text/csv"
            required
          />
        </label>
      </ActionForm>
    );
  }

  return (
    <section className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <header className="space-y-1 border-b border-border pb-4">
        <h2 className="text-xl font-semibold">{t('roster')}</h2>
        <p className="text-sm text-muted-foreground">
          {roster.term.seatCount === null
            ? t('notApproved')
            : t('seatsUsed', { used: roster.entries.length, seats: roster.term.seatCount })}
        </p>
      </header>
      <ul className="grid min-w-0 gap-2 sm:grid-cols-3">
        {Object.entries(roster.counts).map(([status, count]) => (
          <li
            key={status}
            className="rounded-md border border-border bg-muted/30 p-3 text-sm font-medium"
          >
            {t(`statuses.${status}`)}: {count}
          </li>
        ))}
      </ul>
      <div className="min-w-0 space-y-3 rounded-md border border-border p-3 sm:p-4">
        <p className="text-sm text-muted-foreground">{t('seatContinues')}</p>
        {uploadControl}
      </div>
      {roster.entries.length === 0 ? (
        <p className="rounded-md border border-dashed border-border p-4">{t('emptyRoster')}</p>
      ) : (
        <ul className="space-y-3">
          {roster.entries.map(entry => (
            <li
              key={entry.entryId}
              className="min-w-0 space-y-2 rounded-md border border-border p-3 sm:p-4"
            >
              <p className="font-medium">
                {entry.firstName ?? t('erased')} {entry.lastName ?? t('erased')}
              </p>
              <p className="text-sm text-muted-foreground">{entry.email ?? t('erased')}</p>
              <p>{t(`statuses.${entry.status}`)}</p>
              {entry.leftCompany ? (
                <p>{t('leftCompany')}</p>
              ) : (
                roster.term.effective && (
                  <ActionForm
                    operation="markLeftCompany"
                    target={{ ...target, entryId: entry.entryId }}
                  />
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
