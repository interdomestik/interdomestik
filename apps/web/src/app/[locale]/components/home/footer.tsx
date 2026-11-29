import { Link } from '@/i18n/routing';
import { contactInfo } from '@/lib/contact';
import { useTranslations } from 'next-intl';

const linkClassName =
  'inline-flex items-center justify-center rounded-sm px-2 py-1 text-muted-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring [@media(any-pointer:coarse)]:min-h-11 [@media(any-pointer:coarse)]:min-w-11';

export function Footer() {
  const t = useTranslations('footer');
  const { phone, telHref, whatsapp } = contactInfo;

  return (
    <footer className="border-t border-border bg-[hsl(var(--surface))] font-sans text-sm">
      <ul className="container mx-auto flex list-disc flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 py-2 marker:text-transparent">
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
          <a href="mailto:support@interdomestik.com" className={linkClassName}>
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
      <p className="container mx-auto px-4 pb-3 text-center text-xs text-muted-foreground">
        {t('disclaimer')}
      </p>
    </footer>
  );
}
