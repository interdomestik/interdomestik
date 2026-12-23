import { useTranslations } from 'next-intl';
import { QUESTION_HEADING_CLASS } from './journey-styles';

export function FlightNoScriptGuidance() {
  const t = useTranslations('flightJourney');
  return (
    <section id="flight-guidance" className="border-b border-border bg-card text-foreground">
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <h2 className={QUESTION_HEADING_CLASS}>{t('noScript.title')}</h2>
        <ul className="mt-6 space-y-3 border-y border-border py-5 text-base leading-7">
          {['body', 'baggage', 'emergency'].map(key => (
            <li key={key} className="flex gap-3">
              <span aria-hidden="true" className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" />
              {t(`noScript.${key}`)}
            </li>
          ))}
        </ul>
        <p className="mt-5 text-base leading-7 text-muted-foreground">{t('noScript.boundary')}</p>
      </div>
    </section>
  );
}
