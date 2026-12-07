import { expect } from 'vitest';
import { ids, phaseTime } from './__tests__/jurist/data.test-support';
import { withJuristFixture, juristRlsTest as test } from './__tests__/jurist/fixture';
import { session } from './__tests__/jurist/assertions.test-support';

test('D1 refuses lone surrogate detail and cursor values before SQL without losing valid Unicode references', async () => {
  await withJuristFixture(
    async ({ reader, createReader, admin }) => {
      const stored = await admin`select c.reference from d1_cases c join d1_assignments a
      on a.tenant_id=c.tenant_id and a.claim_id=c.id where c.id in ('replacement','emoji')
      and a.principal_id=${ids.jurist} and a.state='active' and a.revoked_at is null
      order by c.reference collate "C"`;
      expect(stored.map(row => row.reference)).toEqual([ids.replacement, ids.emoji]);
      let sqlEntries = 0;
      const deniedReader = createReader({
        beforeLock: async () => {
          sqlEntries += 1;
        },
      });
      for (const reference of ['D1-\ud800', 'D1-\udfff']) {
        // This is the alias the UTF-8 driver would otherwise send for either half.
        expect(Buffer.from(reference, 'utf8').toString('utf8')).toBe(ids.replacement);
        expect(await deniedReader.detail(session(), { reference })).toEqual({
          ok: false,
          code: 'invalid',
        });
        expect(await deniedReader.list(session(), { limit: 1, after: reference })).toEqual({
          ok: false,
          code: 'invalid',
        });
      }
      expect(sqlEntries).toBe(0);
      for (const reference of [ids.replacement, ids.emoji]) {
        expect(await reader.detail(session(), { reference })).toEqual({
          ok: true,
          value: {
            reference,
            phase: 'evaluation',
            phaseChangedAt: phaseTime,
            correspondence: [],
            correspondenceTruncated: false,
          },
        });
      }
      expect(await reader.list(session(), { limit: 1, after: ids.second })).toEqual({
        ok: true,
        value: {
          cases: [{ reference: ids.replacement, phase: 'evaluation', phaseChangedAt: phaseTime }],
          total: 4,
          next: ids.replacement,
        },
      });
      expect(await reader.list(session(), { limit: 1, after: ids.replacement })).toEqual({
        ok: true,
        value: {
          cases: [{ reference: ids.emoji, phase: 'evaluation', phaseChangedAt: phaseTime }],
          total: 4,
          next: null,
        },
      });
      expect(await reader.list(session(), { limit: 1, after: ids.emoji })).toEqual({
        ok: true,
        value: { cases: [], total: 4, next: null },
      });
    },
    { unicodeReferences: true }
  );
});
