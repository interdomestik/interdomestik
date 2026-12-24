import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';

const QUESTIONS = ['nothing', 'insured', 'guarantee', 'lawyer', 'year'] as const;

/** Native disclosures: they open without JavaScript and by keyboard. */
export function HomeQuestions() {
  const t = useTranslations('hero.story.questions');
  return (
    <section
      aria-labelledby="home-questions-title"
      data-testid="home-questions"
      className="min-w-0"
    >
      <div data-slot="public-section-head">
        <h2 id="home-questions-title">{t('title')}</h2>
      </div>
      <div className="mt-4 divide-y divide-border border-y border-border">
        {QUESTIONS.map(question => (
          <details key={question} className="group">
            <summary className="flex min-h-[3.125rem] cursor-pointer list-none items-center gap-3 rounded-lg py-2 font-[640] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring forced-colors:focus-visible:outline [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 flex-1">{t(`items.${question}.title`)}</span>
              <ChevronDown
                aria-hidden="true"
                className="h-5 w-5 shrink-0 text-primary transition-transform group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <p className="max-w-[70ch] pb-4 text-muted-foreground">{t(`items.${question}.text`)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
