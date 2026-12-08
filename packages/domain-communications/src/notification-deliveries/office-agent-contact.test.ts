import type { TenantTransaction } from '@interdomestik/database';
import { describe, expect, it, vi } from 'vitest';

import { enqueueOfficeAgentContactNotification } from './office-agent-contact';

const { locale, enqueue } = vi.hoisted(() => ({ locale: vi.fn(), enqueue: vi.fn() }));
vi.mock('../recipient-locale', () => ({ resolveRecipientLocale: locale }));
vi.mock('./in-app', () => ({ enqueueStrictInboxNotification: enqueue }));

const tx = {} as TenantTransaction;
const notice = { id: 'opaque-notice', tenantId: 'tenant_ks', userId: 'recipient' };

describe('office to agent contact notifications', () => {
  it('writes the generic request to the same-transaction inbox in the recipient language', async () => {
    locale.mockResolvedValue('sq');

    await enqueueOfficeAgentContactNotification(tx, {
      ...notice,
      type: 'office_agent_contact_requested',
    });

    expect(locale).toHaveBeenLastCalledWith(tx, notice.tenantId, notice.userId);
    expect(enqueue).toHaveBeenLastCalledWith(tx, {
      ...notice,
      type: 'office_agent_contact_requested',
      title: 'Kërkesë për kontakt',
      content: 'Zyra kërkon që ta kontaktoni këtë klient.',
      actionUrl: '/agent/workspace',
      previewRestricted: false,
    });
  });

  it('uses only generic outcome copy and the static office route', async () => {
    locale.mockResolvedValue('mk');

    await enqueueOfficeAgentContactNotification(tx, {
      ...notice,
      type: 'office_agent_contact_outcome_recorded',
    });

    expect(enqueue).toHaveBeenLastCalledWith(tx, {
      ...notice,
      type: 'office_agent_contact_outcome_recorded',
      title: 'Одговор на барањето за контакт',
      content: 'Агентот го евидентираше исходот од барањето за контакт.',
      actionUrl: '/staff/claims',
      previewRestricted: false,
    });
  });

  it.each(['en', 'sq', 'mk', 'sr', 'de'])('provides both notices in %s', async language => {
    locale.mockResolvedValue(language);
    for (const type of [
      'office_agent_contact_requested',
      'office_agent_contact_outcome_recorded',
    ] as const) {
      await enqueueOfficeAgentContactNotification(tx, { ...notice, type });
      expect(enqueue).toHaveBeenLastCalledWith(
        tx,
        expect.objectContaining({ title: expect.any(String), content: expect.any(String) })
      );
    }
  });

  it('propagates a strict inbox failure to the transaction owner', async () => {
    locale.mockResolvedValue('en');
    enqueue.mockRejectedValueOnce(new Error('Inbox verification failed'));

    await expect(
      enqueueOfficeAgentContactNotification(tx, {
        ...notice,
        type: 'office_agent_contact_requested',
      })
    ).rejects.toThrow('Inbox verification failed');
  });
});
