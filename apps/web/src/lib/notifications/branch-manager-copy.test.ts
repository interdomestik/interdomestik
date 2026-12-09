import { describe, expect, it } from 'vitest';
import { LOCALES } from '@/i18n/locales';

const modules = import.meta.glob('../../messages/*/notifications.json', {
  eager: true,
  import: 'default',
});
type Catalogue = {
  notifications: {
    events: Record<string, { title: string }>;
    branchManager: Record<string, { title: string; content: string }>;
  };
};

describe('branch-manager contact notice copy', () => {
  it.each(LOCALES)('has event titles and the restricted body for %s', locale => {
    const { events, branchManager } = (
      modules[`../../messages/${locale}/notifications.json`] as Catalogue
    ).notifications;
    for (const key of ['officeAgentContactRequested', 'officeAgentContactOutcomeRecorded']) {
      expect(branchManager[key].title).toBe(events[key].title);
      expect(branchManager[key].title).not.toBe(branchManager.unknown.title);
      expect(branchManager[key].content).toBe(branchManager.unknown.content);
    }
  });
});
