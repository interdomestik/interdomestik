import { Link } from '@/i18n/routing';
import { contactInfo } from '@/lib/contact';
import { useTranslations } from 'next-intl';

const linkClassName =
  'inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg px-2.5 py-1 font-[600] text-primary hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring forced-colors:focus-visible:outline';

export function Footer() {
  const t = useTranslations('footer');
  const { phone, telHref, whatsapp } = contactInfo;

  return (
    <footer
      data-wp18-theme="public"
      className="border-t border-border bg-background pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex w-full max-w-[74rem] list-disc flex-wrap items-center justify-center gap-x-1 px-4 pt-4 text-[0.95rem] marker:text-transparent">
        <li>
          <Link href="/legal/privacy" prefetch={false} className={linkClassName}>
            {t('privacy')}
          </Link>
        </li>
        <li>
          <Link href="/legal/terms" prefetch={false} className={linkClassName}>
            {t('terms')}
          </Link>
        </li>
        <li>
          <Link href="/legal/cookies" prefetch={false} className={linkClassName}>
            {t('cookies')}
          </Link>
        </li>
        <li>
          <a href="mailto:info@interdomestik.com" className={linkClassName}>
            {t('emailUs')}
          </a>
        </li>
        {phone && (
          <li>
            <a data-testid="footer-safety-net-call" href={telHref} className={linkClassName}>
              {t('hotlineLabel')}
            </a>
          </li>
        )}
        {whatsapp && (
          <li>
            <a data-testid="footer-safety-net-whatsapp" href={whatsapp} className={linkClassName}>
              {t('safetyNet.whatsapp')}
            </a>
          </li>
        )}
      </ul>
      <p className="mx-auto w-full max-w-[74rem] px-4 pb-6 pt-2 text-center text-sm text-muted-foreground">
        {t('disclaimer')}
      </p>
    </footer>
  );
}
