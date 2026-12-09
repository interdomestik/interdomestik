import type { TenantTransaction } from '@interdomestik/database';

import {
  CONTACT_OUTCOME_NOTICE,
  CONTACT_OUTCOME_WORKSPACE,
  CONTACT_REQUEST_NOTICE,
  CONTACT_REQUEST_WORKSPACE,
} from '../notifications/contact-notice-types';
import { resolveRecipientLocale, type recipientLocales } from '../recipient-locale';
import { enqueueStrictInboxNotification } from './in-app';

type ContactNotice = {
  id: string;
  tenantId: string;
  userId: string;
  type: typeof CONTACT_REQUEST_NOTICE | typeof CONTACT_OUTCOME_NOTICE;
};

type ContactCopy = {
  requested: { title: string; content: string };
  outcome: { title: string; content: string };
};

const localizedCopy: Record<(typeof recipientLocales)[number], ContactCopy> = {
  sq: {
    requested: {
      title: 'Kërkesë për kontakt',
      content: 'Zyra kërkon që ta kontaktoni këtë klient.',
    },
    outcome: {
      title: 'Përgjigje për kërkesën e kontaktit',
      content: 'Agjenti regjistroi rezultatin e kërkesës së kontaktit.',
    },
  },
  mk: {
    requested: {
      title: 'Барање за контакт',
      content: 'Канцеларијата бара да го контактирате овој клиент.',
    },
    outcome: {
      title: 'Одговор на барањето за контакт',
      content: 'Агентот го евидентираше исходот од барањето за контакт.',
    },
  },
  en: {
    requested: {
      title: 'Contact request',
      content: 'The office asks you to contact this client.',
    },
    outcome: {
      title: 'Contact request update',
      content: 'The agent recorded the contact request outcome.',
    },
  },
  sr: {
    requested: {
      title: 'Zahtev za kontakt',
      content: 'Kancelarija vas moli da kontaktirate ovog klijenta.',
    },
    outcome: {
      title: 'Odgovor na zahtev za kontakt',
      content: 'Agent je evidentirao ishod zahteva za kontakt.',
    },
  },
  de: {
    requested: {
      title: 'Kontaktanfrage',
      content: 'Das Büro bittet Sie, diesen Kunden zu kontaktieren.',
    },
    outcome: {
      title: 'Rückmeldung zur Kontaktanfrage',
      content: 'Der Vermittler hat das Ergebnis der Kontaktanfrage erfasst.',
    },
  },
};

export async function enqueueOfficeAgentContactNotification(
  tx: TenantTransaction,
  { id, tenantId, userId, type }: ContactNotice
): Promise<void> {
  const locale = await resolveRecipientLocale(tx, tenantId, userId);
  const isRequest = type === CONTACT_REQUEST_NOTICE;
  const copy = localizedCopy[locale][isRequest ? 'requested' : 'outcome'];

  await enqueueStrictInboxNotification(tx, {
    id,
    tenantId,
    userId,
    type,
    title: copy.title,
    content: copy.content,
    actionUrl: isRequest ? CONTACT_REQUEST_WORKSPACE : CONTACT_OUTCOME_WORKSPACE,
    previewRestricted: false,
  });
}
