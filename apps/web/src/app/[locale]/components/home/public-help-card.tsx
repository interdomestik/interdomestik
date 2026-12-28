import type { SupportContacts } from '@/lib/support-contacts';
import { cn } from '@interdomestik/ui';
import { ArrowUpRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { ViberMark, WhatsappMark } from './contact-channel-icons';
import { HOME_ANCHORS } from './home-anchors';
import { HomeDisclosure } from './home-disclosure';
import { PublicViberCopy } from './public-viber-copy';

export type PublicHelpContacts = Pick<
  SupportContacts,
  'viberDisplay' | 'whatsappDisplay' | 'whatsappHref'
>;

/** One look for both channels: neither the link nor the copy button may stand out. The theme gives
 * buttons alone a minimum height, so it is set here for both. */
const actionClassName =
  'flex !min-h-[3.125rem] w-full items-center justify-between gap-[8px] rounded-xl bg-primary-soft px-[12px] py-2 text-left font-[650] leading-snug text-primary transition-colors hover:bg-[hsl(var(--info-border))] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none forced-colors:border forced-colors:focus-visible:outline';

type ChannelProps = Readonly<{
  children: ReactNode;
  mark: ReactNode;
  name: string;
  number?: string;
  numberClassName?: string;
}>;

function Channel({ children, mark, name, number, numberClassName }: ChannelProps) {
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-2xl bg-card p-[12px] sm:p-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-[12px] gap-y-2">
        {mark}
        <p className="min-w-0">
          <strong className="block font-[650] leading-tight">{name}</strong>
          <span className={cn('block text-sm text-muted-foreground', numberClassName)}>
            {number}
          </span>
        </p>
      </div>
      {children}
    </li>
  );
}

/** The one ordinary help card of the public home. A message is no receipt and opens no case. */
export function PublicHelpCard({ contacts }: Readonly<{ contacts: PublicHelpContacts }>) {
  const t = useTranslations('hero.publicEntry');
  if (!contacts.whatsappHref) return null;
  // Design standard 1.0: a number both channels share stands once where the cards are narrow.
  const shared =
    Boolean(contacts.viberDisplay) && contacts.viberDisplay === contacts.whatsappDisplay;
  const numberClassName = shared ? 'hidden sm:block' : undefined;

  return (
    <section
      id={HOME_ANCHORS.contact}
      tabIndex={-1}
      data-testid="public-help-card"
      aria-labelledby="public-help-title"
      className="grid scroll-mt-24 grid-cols-1 gap-4 outline-none rounded-[1.375rem] bg-primary-soft p-[16px] sm:p-6 md:grid-cols-2 md:items-center md:gap-8 md:p-8"
    >
      <div className="min-w-0">
        <h2 id="public-help-title">{t('helpTitle')}</h2>
        <p className="mt-2">{t('helpDiaspora')}</p>
        <p className="mt-2 text-[0.95rem] text-muted-foreground">
          {t('availability')} {t('helpNoCase')}
        </p>
        {shared ? (
          <p data-testid="public-help-shared-number" className="mt-3 text-[0.95rem] sm:hidden">
            {t('helpSharedNumber')}{' '}
            <strong className="whitespace-nowrap font-[650]">{contacts.viberDisplay}</strong>
          </p>
        ) : null}
      </div>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.25rem),1fr))] items-start gap-2.5 sm:gap-3.5">
        <Channel
          mark={<WhatsappMark />}
          name="WhatsApp"
          number={contacts.whatsappDisplay}
          numberClassName={numberClassName}
        >
          <a
            data-testid="public-help-whatsapp"
            href={contacts.whatsappHref}
            className={actionClassName}
          >
            <span className="min-w-0">{t('whatsappAction')}</span>
            <ArrowUpRight aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
          </a>
        </Channel>
        {contacts.viberDisplay ? (
          <Channel
            mark={<ViberMark />}
            name="Viber"
            number={contacts.viberDisplay}
            numberClassName={numberClassName}
          >
            <PublicViberCopy className={actionClassName} number={contacts.viberDisplay} />
          </Channel>
        ) : null}
      </ul>
    </section>
  );
}

/** The contact stands at the end of the public home, after the services. */
export function PublicHelpSection({ contacts }: Readonly<{ contacts: PublicHelpContacts }>) {
  const t = useTranslations('hero.publicEntry');
  return (
    <div data-wp18-theme="public">
      <div className="mx-auto w-full max-w-[74rem] px-[20px] pb-10 pt-3 [overflow-wrap:anywhere] max-[355px]:px-[12px]">
        <HomeDisclosure label={t('helpTitle')} summaryTestId="public-home-contact">
          <PublicHelpCard contacts={contacts} />
        </HomeDisclosure>
      </div>
    </div>
  );
}
