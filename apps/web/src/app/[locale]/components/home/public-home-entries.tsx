import { Link } from '@/i18n/routing';
import { Car, ChevronRight, CreditCard, Globe2, HeartPulse, House, Plane } from 'lucide-react';
import { useTranslations } from 'next-intl';
import styles from './public-home-entries.module.css';

const ENTRIES = [
  { id: 'vehicle', href: '#public-offer-title', icon: Car },
  { id: 'property', href: '/services', icon: House },
  { id: 'injury', href: '/services', icon: HeartPulse },
  { id: 'diaspora', href: '/help-now#trip-mode-title', icon: Globe2 },
  { id: 'greenCard', href: '/help-now#trip-mode-title', icon: CreditCard, row: true },
  { id: 'flight', href: '#home-flight-limit', icon: Plane, row: true },
] as const;

export function PublicHomeEntries() {
  const t = useTranslations('nav.publicHome.entries');
  return (
    <div className={styles.entries}>
      {ENTRIES.map(entry => {
        const { id, href, icon: Icon } = entry;
        const row = 'row' in entry;
        const attributes = {
          href,
          className: row ? `${styles.entry} ${styles.entryRow}` : styles.entry,
          'data-home-entry': id,
          'data-testid': `public-home-entry-${id}`,
        };
        const content = (
          <>
            <Icon size={18} aria-hidden="true" />
            <strong>{t(`${id}.title`)}</strong>
            <small>{t(`${id}.hint`)}</small>
            <ChevronRight className={styles.entryArrow} size={row ? 16 : 14} aria-hidden="true" />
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
