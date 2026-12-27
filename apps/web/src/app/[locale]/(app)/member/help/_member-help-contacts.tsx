import { formatSafeContactPhone, resolveSafeContactPhone } from '@/lib/safe-contact-hrefs';
import type { SupportContacts } from '@/lib/support-contacts';
import { Card, Row, RowList } from '@interdomestik/ui';
import { MessageCircle, Phone } from 'lucide-react';

import styles from './member-help.module.css';

/** The confirmed numbers of the member's own office. A message there is no receipt. */
export function MemberHelpContacts({
  contacts,
  t,
}: Readonly<{ contacts: SupportContacts; t: (key: string) => string }>) {
  return (
    <section
      aria-labelledby="member-help-contacts"
      className={styles.section}
      data-testid="member-help-contacts"
    >
      <h2 id="member-help-contacts">{t('help.contactsTitle')}</h2>
      <Card>
        <RowList>
          {contacts.whatsappHref ? (
            <Row
              detail={contacts.whatsappDisplay}
              href={contacts.whatsappHref}
              icon={<MessageCircle />}
              title="WhatsApp"
            />
          ) : null}
          {contacts.viberDisplay ? (
            <Row detail={contacts.viberDisplay} icon={<MessageCircle />} title="Viber" />
          ) : null}
          <Row
            detail={formatSafeContactPhone(resolveSafeContactPhone(contacts.phoneE164))}
            href={contacts.telHref}
            icon={<Phone />}
            title={t('help.call')}
          />
        </RowList>
      </Card>
      <p className="type-small">{t('help.contactsHint')}</p>
    </section>
  );
}
