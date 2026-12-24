import { ListChecks, ShieldAlert, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { HOME_ANCHORS } from './home-anchors';
import type { PublicEntryIntent } from './public-entry-intent';

type ClosedSituation = Readonly<{
  /** Fragment of the guidance. The flight one is the address the open page uses as well. */
  anchor: string;
  explanation: string;
  safetyTitle: string;
  safety: readonly string[];
  factsTitle: string;
  /** Limits of the guidance, word for word from the reviewed journey. */
  factsNote?: string;
  facts: readonly string[];
}>;

const NOT_AVAILABLE = 'hero.publicEntry.closedBody';

/**
 * What each situation offers while the public intake is closed. Every safety, evidence and
 * boundary sentence is the reviewed one of the matching journey; none is written again here.
 */
const CLOSED_SITUATIONS: Readonly<Record<PublicEntryIntent, ClosedSituation>> = {
  vehicle: {
    anchor: 'vehicle-guidance',
    explanation: NOT_AVAILABLE,
    safetyTitle: 'freeStart.urgentAdvice.heading',
    safety: [
      'freeStart.urgentAdvice.vehicle.injury',
      'freeStart.urgentAdvice.vehicle.movement',
      'freeStart.urgentAdvice.vehicle.contact',
    ],
    factsTitle: 'accidentJourney.evidence.title',
    factsNote: 'accidentJourney.evidence.body',
    facts: [
      'accidentJourney.evidence.items.scene',
      'accidentJourney.evidence.items.insurance',
      'accidentJourney.evidence.items.context',
      'accidentJourney.evidence.items.reference',
    ],
  },
  injury: {
    anchor: 'injury-guidance',
    explanation: NOT_AVAILABLE,
    safetyTitle: 'injuryJourney.urgent.title',
    safety: ['injuryJourney.urgent.body', 'injuryJourney.urgent.emergency'],
    factsTitle: 'injuryJourney.evidence.title',
    factsNote: 'injuryJourney.evidence.body',
    facts: [
      'injuryJourney.evidence.items.incident',
      'injuryJourney.evidence.items.photos',
      'injuryJourney.evidence.items.costs',
      'injuryJourney.evidence.items.impact',
    ],
  },
  property: {
    anchor: 'property-guidance',
    explanation: NOT_AVAILABLE,
    safetyTitle: 'freeStart.urgentAdvice.heading',
    safety: [
      'freeStart.urgentAdvice.property.danger',
      'freeStart.urgentAdvice.property.utilities',
      'freeStart.urgentAdvice.property.contact',
    ],
    factsTitle: 'propertyJourney.evidence.title',
    factsNote: 'propertyJourney.evidence.body',
    facts: [
      'propertyJourney.evidence.items.safePhotos',
      'propertyJourney.evidence.items.inventory',
      'propertyJourney.evidence.items.receipts',
    ],
  },
  flight: {
    anchor: 'flight-guidance',
    explanation: 'flightJourney.result.boundary',
    safetyTitle: 'flightJourney.priority.title',
    safety: [
      'flightJourney.priority.body',
      'flightJourney.priority.expenses',
      'flightJourney.priority.emergency',
    ],
    factsTitle: 'flightJourney.result.evidenceTitle',
    facts: [
      'flightJourney.result.evidence.booking',
      'flightJourney.result.evidence.messages',
      'flightJourney.result.evidence.choices',
      'flightJourney.result.evidence.receipts',
    ],
  },
};

const SITUATION_ORDER = ['vehicle', 'injury', 'property', 'flight'] as const;

export function closedSituationHref(situation: PublicEntryIntent): `#${string}` {
  return `#${CLOSED_SITUATIONS[situation].anchor}`;
}

type GuidanceListProps = Readonly<{
  icon: LucideIcon;
  items: readonly string[];
  note?: string;
  title: string;
}>;

function GuidanceList({ icon: Icon, items, note, title }: GuidanceListProps) {
  return (
    <div className="min-w-0">
      <h3 className="flex items-start gap-[10px] font-[650]">
        <Icon aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-primary" />
        <span className="min-w-0">{title}</span>
      </h3>
      {note ? <p className="mt-2 text-[0.95rem] text-muted-foreground">{note}</p> : null}
      <ul className="mt-3 space-y-2.5">
        {items.map(item => (
          <li key={item} className="flex gap-[10px]">
            <span
              aria-hidden="true"
              className="mt-[0.55em] h-[6px] w-[6px] shrink-0 rounded-full bg-primary"
            />
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GuidanceBody({ content }: Readonly<{ content: ClosedSituation }>) {
  const t = useTranslations();
  return (
    <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-10">
      <GuidanceList
        icon={ShieldAlert}
        title={t(content.safetyTitle)}
        items={content.safety.map(key => t(key))}
      />
      <GuidanceList
        icon={ListChecks}
        title={t(content.factsTitle)}
        note={content.factsNote ? t(content.factsNote) : undefined}
        items={content.facts.map(key => t(key))}
      />
    </div>
  );
}

/**
 * The guided intake needs JavaScript. Without it, its three situations offer the same reviewed
 * guidance as the closed page; the flight one has its own.
 */
export function NoScriptSituationGuidance() {
  const t = useTranslations();
  return (
    <div
      data-testid="no-script-situations"
      className="mx-auto w-full max-w-[74rem] px-[16px] pt-6 sm:px-6"
    >
      <p>{t(NOT_AVAILABLE)}</p>
      {(['vehicle', 'injury', 'property'] as const).map(situation => (
        <details key={situation} className="border-b border-border py-3">
          <summary className="min-h-11 cursor-pointer py-2 font-[650]">
            {t(`hero.publicEntry.${situation}`)}
          </summary>
          <GuidanceBody content={CLOSED_SITUATIONS[situation]} />
        </details>
      ))}
    </div>
  );
}

/**
 * The destination of the four situations while the public intake is closed. The browser shows the
 * chosen one through its fragment, so the choice, the Back button and a shared link work the same
 * before hydration and without JavaScript.
 */
export function ClosedSituationGuidance() {
  const t = useTranslations();

  return SITUATION_ORDER.map(situation => {
    const content = CLOSED_SITUATIONS[situation];
    const headingId = `${content.anchor}-heading`;
    return (
      <section
        key={situation}
        id={content.anchor}
        data-testid={`closed-situation-${situation}`}
        aria-labelledby={headingId}
        tabIndex={-1}
        className="mt-6 hidden scroll-mt-[8.5rem] rounded-[1.375rem] bg-background p-[16px] target:block focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:border forced-colors:focus-visible:outline sm:scroll-mt-24 sm:p-8"
      >
        <h2 id={headingId}>{t(`hero.publicEntry.${situation}`)}</h2>
        <p className="mt-2 max-w-3xl">{t(content.explanation)}</p>
        <GuidanceBody content={content} />
        <p className="mt-6">
          <a
            href={`#${HOME_ANCHORS.contact}`}
            className="inline-flex min-h-11 items-center rounded-md font-[650] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            {t('hero.publicEntry.closedContact')}
          </a>
        </p>
      </section>
    );
  });
}
