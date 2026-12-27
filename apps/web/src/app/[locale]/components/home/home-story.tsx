import { Link } from '@/i18n/routing';
import { MEMBERSHIP_STORY_ID, PUBLIC_MEMBERSHIP_ENTRY_HREF } from '@/lib/public-membership-entry';
import { PublicMembership, PublicTrust } from '@interdomestik/ui';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { forwardRef, type AnchorHTMLAttributes } from 'react';
import { HomeDisclosure } from './home-disclosure';
import { HomeQuestions } from './home-questions';
import { HomeServices } from './home-services';
import { HomeSteps } from './home-steps';
import { PublicOfferCard } from './public-offer-card';
import { PublicStepLink } from './public-step';

/** While sales are closed the membership action is a question to the office, not a price page. */
const AskAboutMembership = forwardRef<
  HTMLAnchorElement,
  AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }
>(function AskAboutMembership(props, ref) {
  return <PublicStepLink {...props} ref={ref} step="member" />;
});

const linkClassName =
  'inline-flex min-h-11 min-w-11 items-center rounded-md font-[640] text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring forced-colors:focus-visible:outline';

function FreeForEveryone() {
  const t = useTranslations('hero.story.free');
  return (
    <section
      aria-labelledby="home-free-title"
      data-testid="home-free"
      className="flex min-w-0 flex-wrap items-center justify-between gap-4 border-y border-border py-5"
    >
      <div className="min-w-0 flex-[1_1_16rem]">
        <h2 id="home-free-title" className="!text-[1.375rem]">
          {t('title')}
        </h2>
        <p className="mt-1">{t('text')}</p>
      </div>
      <Link
        href="/help-now"
        prefetch={false}
        className="inline-flex min-h-12 items-center gap-3 rounded-xl border border-[hsl(var(--border-strong))] px-5 py-3 font-[650] text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
      >
        <span className="min-w-0">{t('action')}</span>
        <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" />
      </Link>
    </section>
  );
}

/**
 * The lower half of the public home: the services, the membership, then the proof.
 * It offers the membership only while new sales are open; otherwise it says what works today.
 */
export function HomeStory({ salesOpen }: Readonly<{ salesOpen: boolean }>) {
  const t = useTranslations('hero.story');
  const item = (group: string) => ({ title: t(`${group}.title`), text: t(`${group}.text`) });
  const membership = salesOpen
    ? {
        action: { href: PUBLIC_MEMBERSHIP_ENTRY_HREF, label: t('membership.action') },
        linkAs: Link,
      }
    : {
        action: { href: '#membership-question', label: t('membership.askAction') },
        actionVariant: 'outline' as const,
        linkAs: AskAboutMembership,
        note: t('membership.closedNote'),
      };

  return (
    <div
      data-testid="home-story"
      data-state={salesOpen ? 'open' : 'closed'}
      data-wp18-theme="public"
    >
      <div className="mx-auto grid w-full max-w-[74rem] grid-cols-1 gap-3 px-[20px] pt-3 [overflow-wrap:anywhere] max-[355px]:px-[12px]">
        <HomeDisclosure label={t('services.title')} summaryTestId="public-home-services">
          <div className="grid min-w-0 gap-6">
            <PublicOfferCard />
            <HomeServices />
          </div>
        </HomeDisclosure>
        <HomeDisclosure label={t('membership.title')} summaryTestId="public-home-membership">
          <div className="grid min-w-0 gap-6">
            <div className="min-w-0">
              <PublicMembership
                id={MEMBERSHIP_STORY_ID}
                className="scroll-mt-24"
                title={t('membership.title')}
                facts={[
                  t('membership.facts.orientation'),
                  t('membership.facts.compare'),
                  t('membership.facts.updates'),
                  t('membership.facts.together'),
                ]}
                card={{
                  label: t('membership.card.label'),
                  sampleLabel: t('membership.card.sample'),
                  title: t('membership.card.name'),
                  detail: t('membership.card.detail'),
                }}
                {...membership}
              />
              <p className="mt-2">
                <Link href="/login" prefetch={false} className={linkClassName}>
                  {t('membership.memberAction')}
                </Link>
              </p>
            </div>
            <FreeForEveryone />
            <HomeSteps />
            <PublicTrust
              title={t('trust.title')}
              facts={[
                item('trust.items.side'),
                item('trust.items.costs'),
                item('trust.items.language'),
                item('trust.items.company'),
              ]}
            />
            <HomeQuestions />
          </div>
        </HomeDisclosure>
      </div>
    </div>
  );
}
