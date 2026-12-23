import { Globe2, MessageCircle, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ClosedSituationGuidance } from './closed-situation-guidance';
import { PublicSituationActions } from './public-situation-actions';

type PublicSupportPanelProps = Readonly<{ whatsappHref?: string }>;
type PublicEntryActionsProps = PublicSupportPanelProps & Readonly<{ publicIntakeOpen: boolean }>;

const contactCardClassName =
  'flex min-h-11 items-start gap-[12px] rounded-[1.0625rem] border border-border bg-background p-[16px] text-foreground transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none forced-colors:focus-visible:outline';
const contactIconClassName =
  'h-[40px] w-[40px] shrink-0 rounded-xl bg-primary-soft p-[10px] text-primary';

export function PublicSupportPanel({ whatsappHref }: PublicSupportPanelProps) {
  const t = useTranslations('hero.publicEntry');

  return (
    <div className="mt-6 grid grid-cols-1 gap-2.5 sm:mt-8 sm:gap-3.5 md:grid-cols-2">
      {whatsappHref ? (
        <>
          <a href={whatsappHref} className={contactCardClassName}>
            <MessageCircle aria-hidden="true" className={contactIconClassName} />
            <span className="min-w-0">
              <strong className="block font-[650] text-primary">{t('whatsappLink')}</strong>
              <small className="mt-1 block text-sm text-muted-foreground">
                {t('availability')}
              </small>
            </span>
          </a>
          <a href={whatsappHref} className={contactCardClassName}>
            <Globe2 aria-hidden="true" className={contactIconClassName} />
            <span className="min-w-0">
              <small className="block text-xs font-[650] uppercase tracking-[0.06em] text-muted-foreground">
                {t('diasporaEyebrow')}
              </small>
              <strong className="mt-1 block font-[650] text-primary">{t('diasporaLink')}</strong>
            </span>
          </a>
        </>
      ) : null}
      <p className="flex items-start gap-[12px] rounded-[1.0625rem] border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-surface))] p-[16px] text-[0.95rem] leading-6 text-foreground">
        <ShieldAlert
          aria-hidden="true"
          className="mt-0.5 h-[20px] w-[20px] shrink-0 text-warning-soft-foreground"
        />
        <span className="min-w-0">{t('emergency')}</span>
      </p>
      <div className="flex items-start gap-[12px] rounded-[1.0625rem] border border-[hsl(var(--success-border))] bg-[hsl(var(--success-surface))] p-[16px]">
        <ShieldCheck
          aria-hidden="true"
          className="mt-0.5 h-[20px] w-[20px] shrink-0 text-success-soft-foreground"
        />
        <p className="min-w-0">
          <strong className="block font-[650] text-foreground">{t('privacyTitle')}</strong>
          <span className="mt-1 block text-[0.95rem] leading-6 text-muted-foreground">
            {t('privacyBody')}
          </span>
        </p>
      </div>
    </div>
  );
}

export function PublicEntryActions({ publicIntakeOpen, whatsappHref }: PublicEntryActionsProps) {
  return (
    <>
      <PublicSituationActions publicIntakeOpen={publicIntakeOpen} />
      {publicIntakeOpen ? null : <ClosedSituationGuidance />}
      <PublicSupportPanel whatsappHref={whatsappHref} />
    </>
  );
}
