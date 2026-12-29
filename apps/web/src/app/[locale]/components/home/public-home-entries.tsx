import { Link } from '@/i18n/routing';
import { Car, CreditCard, Globe2, HeartPulse, House, Plane } from 'lucide-react';
import { useTranslations } from 'next-intl';
import styles from './public-home.module.css';

const ENTRIES = [
  { id: 'vehicle', href: '#public-offer-title', icon: Car },
  { id: 'property', href: '/services', icon: House },
  { id: 'injury', href: '/services', icon: HeartPulse },
  { id: 'diaspora', href: '/help-now#trip-mode-title', icon: Globe2 },
  { id: 'greenCard', href: '/help-now#trip-mode-title', icon: CreditCard },
  { id: 'flight', href: '#home-flight-limit', icon: Plane },
] as const;

export function PublicHomeEntries() {
  const t = useTranslations('nav.publicHome.entries');
  return (
    <div className={styles.entries}>
      {ENTRIES.map(({ id, href, icon: Icon }) => {
        const attributes = {
          href,
          className: styles.entry,
          'data-testid': `public-home-entry-${id}`,
        };
        const content = (
          <>
            <Icon size={18} aria-hidden="true" />
            <span>
              <strong>{t(`${id}.title`)}</strong>
              <small>{t(`${id}.hint`)}</small>
            </span>
          </>
        );

        if (href.startsWith('#')) {
          return (
            <a key={id} {...attributes}>
              {content}
            </a>
          );
        }

        return (
          <Link key={id} {...attributes} prefetch={false}>
            {content}
          </Link>
        );
      })}
    </div>
  );
}
