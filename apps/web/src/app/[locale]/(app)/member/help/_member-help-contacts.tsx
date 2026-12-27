import type { getMemberSupportContacts } from '@/lib/support-contacts';
import { Card, Row, RowList } from '@interdomestik/ui';
import { MessageCircle, Phone } from 'lucide-react';

import styles from './member-help.module.css';

/** The confirmed numbers of the member's own office. A message there is no receipt. */
export function MemberHelpContacts({
  contacts,
  t,
}: Readonly<{
  contacts: ReturnType<typeof getMemberSupportContacts>;
  t: (key: string) => string;
}>) {
  if (!contacts || !(contacts.phone || contacts.whatsappHref || contacts.viberDisplay)) return null;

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
          {contacts.phone ? (
            <Row
              detail={contacts.phone.phoneDisplay}
              href={contacts.phone.telHref}
              icon={<Phone />}
              title={t('help.call')}
            />
          ) : null}
        </RowList>
      </Card>
      <p className="type-small">{t('help.contactsHint')}</p>
    </section>
  );
}
