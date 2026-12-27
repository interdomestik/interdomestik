import { Link } from '@/i18n/routing';
import { getSupportContacts } from '@/lib/support-contacts';
import { useLocale, useTranslations } from 'next-intl';

const linkClassName =
  'inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg px-2.5 py-1 font-[600] text-primary hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring forced-colors:focus-visible:outline';

type FooterProps = Readonly<{
  /** The country of the host. Without one the language decides, as in the help card. */
  tenantId?: string | null;
  /** The host is not known yet: better no number for a moment than the one of another country. */
  countryPending?: boolean;
}>;

export function Footer({ tenantId, countryPending = false }: FooterProps) {
  const t = useTranslations('footer');
  const help = useTranslations('hero.publicEntry');
  const { telHref, whatsappHref } = getSupportContacts({ locale: useLocale(), tenantId });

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
        {!countryPending && (
          <li>
            <a data-testid="footer-safety-net-call" href={telHref} className={linkClassName}>
              {t('contact')}
            </a>
          </li>
        )}
        {!countryPending && whatsappHref && (
          <li>
            <a
              data-testid="footer-safety-net-whatsapp"
              href={whatsappHref}
              className={linkClassName}
            >
              {help('whatsappAction')}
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
