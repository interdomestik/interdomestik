import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { LOCALES } from '@/i18n/locales';
import {
  NOTIFICATION_EVENT_KEYS,
  notificationClaimId,
  notificationDisplayCopy,
} from './display-copy';

vi.unmock('next-intl');
const modules = import.meta.glob('../../messages/*/notifications.json', {
  eager: true,
  import: 'default',
});
const row = {
  type: 'new_message',
  content: 'Update on: member-comms-thread-owned',
  actionUrl: '/member/claims/member-comms-thread-owned',
};

describe('notification presentation mapping', () => {
  it.each(LOCALES)('localizes event titles and bodies without raw thread ids in %s', locale => {
    const messages = modules[`../../messages/${locale}/notifications.json`] as Parameters<
      typeof createTranslator
    >[0]['messages'];
    const t = createTranslator({ locale, messages, namespace: 'notifications' });
    for (const type of Object.keys(NOTIFICATION_EVENT_KEYS)) {
      const copy = notificationDisplayCopy({ ...row, type }, t, 'CLM-2026-123');
      expect(copy.title).not.toMatch(/events\.|notifications\./);
      expect(copy.content).toContain('CLM-2026-123');
      expect(copy.content).not.toContain('member-comms-');
    }
    if (locale !== 'en') expect(notificationDisplayCopy(row, t).title).not.toBe('New Message');
  });
  it.each(LOCALES)('localizes staff notices without loading claim detail in %s', locale => {
    const messages = modules[`../../messages/${locale}/notifications.json`] as Parameters<
      typeof createTranslator
    >[0]['messages'];
    const t = createTranslator({ locale, messages, namespace: 'notifications' });
    const staff = {
      ...row,
      type: 'staff_member_message',
      title: '—',
      content: 'vehicle',
      actionUrl: '/staff/claims/claim',
    };
    expect(notificationClaimId(staff)).toBeNull();
    expect(notificationDisplayCopy(staff, t, 'Private title')).toEqual({
      title: t('staff.claimWithoutNumber'),
      content: t('staff.content', {
        event: t('events.staff_member_message.title'),
        category: t('staff.categories.vehicle'),
      }),
    });
  });

  it.each(LOCALES)('titles office-agent contact notices from the catalogue in %s', locale => {
    const messages = modules[`../../messages/${locale}/notifications.json`] as Parameters<
      typeof createTranslator
    >[0]['messages'];
    const t = createTranslator({ locale, messages, namespace: 'notifications' });
    const unknown = notificationDisplayCopy({ ...row, type: '__unknown__' }, t).title;
    const stored = { content: 'Stored fixed body', actionUrl: '/agent/workspace' };
    const titles = ['office_agent_contact_requested', 'office_agent_contact_outcome_recorded'].map(
      type => {
        const copy = notificationDisplayCopy({ ...stored, type, title: 'Stale English' }, t);
        expect(copy.content).toBe('Stored fixed body');
        return copy.title;
      }
    );
    expect(new Set(titles).size).toBe(2);
    for (const title of titles) {
      expect(title).not.toBe(unknown);
      expect(title).not.toBe('Stale English');
      expect(title).not.toMatch(/events\.|notifications\./);
    }
  });

  it('keeps a stored human title and substitutes neutral copy for unavailable claims', () => {
    const t = (key: string, args?: Record<string, string>) => args?.claim ?? key;
    expect(notificationDisplayCopy({ ...row, content: 'Update on: Car damage' }, t).content).toBe(
      'Car damage'
    );
    expect(notificationDisplayCopy(row, t).content).toBe('yourClaim');
    expect(notificationDisplayCopy({ ...row, type: '__proto__' }, t).title).toBe(
      'events.unknown.title'
    );
  });
  it('does not interpret arbitrary, external or nested action URLs as claim references', () => {
    for (const actionUrl of [
      'https://evil.test/member/claims/id',
      '/member/claims/id/documents',
      '/member?claim=id',
      '/member/claims/number/CLM-1',
    ]) {
      expect(notificationClaimId({ ...row, actionUrl })).toBeNull();
    }
    expect(notificationClaimId({ ...row, actionUrl: '/sq/member/claims/id?tab=messages' })).toBe(
      'id'
    );
  });
});
