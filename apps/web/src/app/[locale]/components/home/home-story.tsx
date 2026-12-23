import { Link } from '@/i18n/routing';
import { MEMBERSHIP_STORY_ID, PUBLIC_MEMBERSHIP_ENTRY_HREF } from '@/lib/public-membership-entry';
import { PublicBenefits, PublicClosing, PublicMembership, PublicTrust } from '@interdomestik/ui';
import { Eye, FolderOpen, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { HomeQuestions } from './home-questions';
import { HomeSteps } from './home-steps';
import { HOME_ANCHORS } from './home-anchors';

/**
 * The lower half of the public home: what the service gives, then the proof, then one action.
 * It offers the membership only while new sales are open; otherwise it says what works today.
 */
export function HomeStory({ salesOpen }: Readonly<{ salesOpen: boolean }>) {
  const t = useTranslations('hero.story');
  const item = (group: string) => ({ title: t(`${group}.title`), text: t(`${group}.text`) });
  const state = salesOpen ? 'open' : 'closed';
  const membership = salesOpen
    ? { action: { href: PUBLIC_MEMBERSHIP_ENTRY_HREF, label: t('membership.action') } }
    : {
        action: { href: '/login', label: t('membership.memberAction') },
        actionVariant: 'outline' as const,
        note: t('membership.closedNote'),
      };

  return (
    <div
      data-testid="home-story"
      data-state={state}
      data-wp18-theme="public"
      className="border-t border-border bg-card"
    >
      <div className="mx-auto grid w-full max-w-[74rem] grid-cols-1 gap-10 px-[16px] py-10 sm:px-6 min-[900px]:gap-16 min-[900px]:py-16">
        <PublicBenefits
          title={t('benefits.title')}
          intro={t('benefits.intro')}
          items={[
            { icon: <Eye />, ...item('benefits.items.start') },
            { icon: <ShieldCheck />, ...item('benefits.items.prepare') },
            { icon: <FolderOpen />, ...item('benefits.items.progress') },
          ]}
        />
        <HomeSteps state={state} />
        <PublicMembership
          id={MEMBERSHIP_STORY_ID}
          className="scroll-mt-24"
          title={t('membership.title')}
          facts={[
            t('membership.facts.orientation'),
            t('membership.facts.documents'),
            t('membership.facts.updates'),
            t('membership.facts.together'),
          ]}
          card={{
            label: t('membership.card.label'),
            sampleLabel: t('membership.card.sample'),
            title: t('membership.card.name'),
            detail: t('membership.card.detail'),
          }}
          linkAs={Link}
          {...membership}
        />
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
        <PublicClosing
          title={t(`closing.${state}.title`)}
          action={{
            href: salesOpen ? PUBLIC_MEMBERSHIP_ENTRY_HREF : `#${HOME_ANCHORS.choices}`,
            label: t(`closing.${state}.action`),
          }}
          contact={{ href: `#${HOME_ANCHORS.contact}`, label: t('closing.contact') }}
          linkAs={Link}
        />
      </div>
    </div>
  );
}
