/* @vitest-environment node */
import { readFileSync } from 'node:fs';
import { createTranslator, type AbstractIntlMessages } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { mergeMessages } from '@/i18n/utils/merge';
import { auditCodeKey, auditCodeKeys, otherAuditActionKey } from './audit-code-labels';
import { auditFields, discoverAuditWriters } from './audit-writer-inventory.test-support';

vi.unmock('next-intl');

type CatalogMessages = NonNullable<Parameters<typeof createTranslator>[0]['messages']>;

const namespaces = [
  'admin-audit-log',
  'admin-branches',
  'admin-failed-deliveries',
  'admin-leads',
  'admin-users',
  'agent-crm',
  'claims',
  'common',
  'nav',
] as const;

describe('audit log code names', () => {
  it('names every statically discoverable audit writer code', () => {
    const writes = discoverAuditWriters();
    for (const field of auditFields) {
      const entries = writes.filter(entry => entry.field === field);
      expect(entries.length, field).toBeGreaterThan(0);
      const missing = entries
        .filter(({ code }) => !auditCodeKey(field, code))
        .map(({ code, file, line }) => [code, file, line].join(':'));
      expect(missing, field).toEqual([]);
      expect(new Set(Object.keys(auditCodeKeys[field]))).toEqual(
        new Set(entries.map(({ code }) => code))
      );
    }
  });

  it.each(['sq', 'mk', 'en', 'de', 'sr'])('has a plain label for every key in %s', locale => {
    const messages = namespaces.reduce((merged, namespace) => {
      const url = new URL(`../../../../messages/${locale}/${namespace}.json`, import.meta.url);
      const catalog = JSON.parse(readFileSync(url, 'utf8')) as AbstractIntlMessages;
      return mergeMessages(merged, catalog) as AbstractIntlMessages;
    }, {} as AbstractIntlMessages);
    const t = createTranslator<CatalogMessages>({
      locale,
      messages,
      onError: error => {
        throw error;
      },
    });
    const keys = new Set([
      ...Object.values(auditCodeKeys).flatMap(group => Object.values(group)),
      otherAuditActionKey,
    ]);
    for (const key of keys) {
      expect(t(key).trim(), key).not.toBe('');
    }
  });

  it.each(['constructor', '__proto__', '<img src=x>'])('leaves %s to the fallback', code => {
    for (const field of auditFields) expect(auditCodeKey(field, code)).toBeUndefined();
  });
});
