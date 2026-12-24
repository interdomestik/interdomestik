'use client';

import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from '@interdomestik/ui';
import { ArrowUpRight, Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  createContext,
  forwardRef,
  useContext,
  useImperativeHandle,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type MouseEvent,
} from 'react';
import { HOME_ANCHORS } from './home-anchors';
import type { PublicHelpContacts } from './public-help-card';

const PublicContactsContext = createContext<PublicHelpContacts | null>(null);

/** The office of the visitor's country, for every step that ends in a message to it. */
export const PublicContactsProvider = PublicContactsContext.Provider;

export type PublicStepName = 'offer' | 'legal' | 'member';

type PublicStepLinkProps = Readonly<
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href?: string; step: PublicStepName }
>;

const actionClassName = '!h-auto !min-h-12 w-full gap-[10px] !whitespace-normal text-center';

function OfferNeeds() {
  const t = useTranslations('hero.publicEntry.step.offer');
  return (
    <div className="space-y-3">
      <h3 className="font-[650]">{t('needTitle')}</h3>
      <ul className="space-y-1">
        {(['offer', 'photos', 'estimate'] as const).map(need => (
          <li key={need} className="flex gap-[10px]">
            <Check aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-success" />
            <span className="min-w-0">{t(`need.${need}`)}</span>
          </li>
        ))}
      </ul>
      <h3 className="font-[650]">{t('howTitle')}</h3>
      <p className="type-small">{t('how')}</p>
      {/* Said before any button: nothing can be uploaded here yet. */}
      <p
        data-testid="public-step-not-open"
        className="rounded-xl bg-[hsl(var(--warning-surface))] px-[14px] py-3 text-[0.95rem]"
      >
        {t('notOpen')}
      </p>
    </div>
  );
}

function StepMessage({
  step,
  whatsappHref,
  onClose,
}: Readonly<{ step: PublicStepName; whatsappHref: string; onClose: () => void }>) {
  const t = useTranslations('hero.publicEntry.step');
  const help = useTranslations('hero.publicEntry');
  const [outcome, setOutcome] = useState<'copied' | 'copyFailed' | null>(null);
  const message = t(`${step}.message`);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setOutcome('copied');
    } catch {
      setOutcome('copyFailed');
    }
  };

  return (
    <div className="space-y-3">
      <p data-testid="public-step-message" className="rounded-xl bg-primary-soft px-[14px] py-3">
        {message}
      </p>
      <DialogDescription className="text-[0.95rem]">
        {t('ready')} {t('noMedical')}
      </DialogDescription>
      <Button asChild className={actionClassName}>
        <a
          data-testid="public-step-whatsapp"
          href={`${whatsappHref}?text=${encodeURIComponent(message)}`}
          rel="noopener"
          target="_blank"
        >
          {help('whatsappAction')}
          <ArrowUpRight aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
        </a>
      </Button>
      <Button type="button" variant="outline" className={actionClassName} onClick={copy}>
        {t('copy')}
      </Button>
      <output className="block text-sm empty:hidden">{outcome ? t(outcome) : null}</output>
      <Button type="button" variant="secondary" className={actionClassName} onClick={onClose}>
        {t('close')}
      </Button>
    </div>
  );
}

/**
 * A step that ends in a message the visitor sends themselves. It sends nothing and opens no case.
 * Without JavaScript, or without a known office, it is a plain link to the contact card.
 */
export const PublicStepLink = forwardRef<HTMLAnchorElement, PublicStepLinkProps>(
  function PublicStepLink({ step, onClick, href: _href, children, ...props }, ref) {
    const t = useTranslations('hero.publicEntry.step');
    const contacts = useContext(PublicContactsContext);
    const [open, setOpen] = useState(false);
    const link = useRef<HTMLAnchorElement>(null);
    useImperativeHandle(ref, () => link.current as HTMLAnchorElement);
    const whatsappHref = contacts?.whatsappHref;

    const show = (event: MouseEvent<HTMLAnchorElement>) => {
      onClick?.(event);
      if (!whatsappHref) return;
      event.preventDefault();
      setOpen(true);
    };

    return (
      <>
        <a
          {...props}
          ref={link}
          href={`#${HOME_ANCHORS.contact}`}
          onClick={show}
          aria-haspopup={whatsappHref ? 'dialog' : undefined}
        >
          {children}
        </a>
        {whatsappHref ? (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent
              data-wp18-theme="public"
              data-testid={`public-step-${step}`}
              closeLabel={t('close')}
              // One column that may shrink, and paddings in px: doubled text gets the width.
              className="grid-cols-[minmax(0,1fr)] !p-[20px] [overflow-wrap:anywhere]"
              onCloseAutoFocus={event => {
                event.preventDefault();
                link.current?.focus();
              }}
            >
              <DialogTitle className="pr-[calc(3.5rem-20px)] leading-snug">
                {t(`${step}.title`)}
              </DialogTitle>
              {step === 'offer' ? <OfferNeeds /> : null}
              <StepMessage step={step} whatsappHref={whatsappHref} onClose={() => setOpen(false)} />
            </DialogContent>
          </Dialog>
        ) : null}
      </>
    );
  }
);
