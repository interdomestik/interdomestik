import { useTranslations } from 'next-intl';

const STEPS = ['first', 'second', 'third'] as const;

/** Three numbered steps. The first one says that flights get guidance only, in both states. */
export function HomeSteps({ state }: Readonly<{ state: 'closed' | 'open' }>) {
  const t = useTranslations('hero.story.steps');
  return (
    <section aria-labelledby="home-steps-title" data-testid="home-steps" className="min-w-0">
      <div data-slot="public-section-head">
        <h2 id="home-steps-title">{t(`${state}.title`)}</h2>
      </div>
      {/* The kept list style lets Safari announce a list; the flex items draw no marker. */}
      <ol className="mt-5 grid list-decimal grid-cols-1 gap-5 min-[900px]:grid-cols-3 min-[900px]:gap-8">
        {STEPS.map((step, index) => (
          <li key={step} className="flex min-w-0 items-start gap-4">
            <span aria-hidden="true" data-slot="tile" className="text-lg font-[680] leading-none">
              {index + 1}
            </span>
            <div className="min-w-0 space-y-1">
              <h3>{t(`${state}.${step}.title`)}</h3>
              <p className="type-small">{t(`${state}.${step}.text`)}</p>
              {step === 'first' ? (
                <p data-testid="home-flight-limit" className="type-small">
                  {t(`${state}.first.flights`)}
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
