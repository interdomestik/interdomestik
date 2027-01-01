import { describe, expect, it, vi } from 'vitest';
import type { DisposableClient } from '../../../../database/src/disposable-client';
import type { Scope } from '../protocol.server';
import type { Place } from '../matrix-boundaries.test-support';
import { runMatrix, type MatrixCell } from './recovery-matrix.test-support';
import { sampleFixture } from './wp18-fixture-evidence.test-support';
import * as timing from './wp18-timing.test-support';

const uuid = (value: number) => `10000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const row = (name: string, fields: Record<string, unknown>) => ({ name, fields });
const tenant = row('tenants', { id: 'tenant' });
const grant = (actor: string, id: string, ref: string, source: string | null = 'direct') =>
  row('membership_import_assignments', {
    id,
    staff_user_id: actor,
    capacity: 'import',
    source_key: source,
    evidence_ref: 'assignment:' + ref,
  });

async function fingerprint(
  rows: ReturnType<typeof row>[],
  upload?: { listId: string; key: string }
) {
  const spy = vi.spyOn(timing, 'recordFixture');
  let clocks = 0;
  const db = ((parts: TemplateStringsArray) => {
    if (parts[0]?.includes('clock_timestamp')) {
      const at = `2027-01-01T00:00:0${clocks++ === 0 ? 0 : 5}`;
      return Promise.resolve([{ instant: at + '+00:00', local: at, utc: at }]);
    }
    if (parts.length === 2 && parts[0] === '') return Promise.resolve([tenant, ...rows]);
    if (parts[0]?.includes('l.submitted_at')) return Promise.resolve([]);
    return {};
  }) as unknown as DisposableClient;
  try {
    const sample = await sampleFixture(db);
    await sample(
      {
        s: { tenant: 'tenant', staff: 'staff', submit: 'submit' },
        peer: 'peer',
        rival: 'rival',
        partial: 'partial',
        broker: 'broker',
      },
      { mac: (kind: string) => kind + '-value' } as Scope,
      new Uint8Array(),
      { digest: 'list-digest', rows: [{ alias: 'first-alias', ref: 'first-evidence' }] },
      upload
    );
    return spy.mock.calls[0][0].fingerprint;
  } finally {
    spy.mockRestore();
  }
}

describe('WP18 fixture comparison', () => {
  it('preserves sharing of opaque references while allowing fresh IDs and row order', async () => {
    const baseline = await fingerprint([
      grant('staff', 'submit', uuid(1)),
      grant('peer', 'peer-grant', uuid(2)),
    ]);
    expect(
      await fingerprint([grant('peer', 'new-grant', uuid(4)), grant('staff', 'submit', uuid(3))])
    ).toBe(baseline);
    expect(
      await fingerprint([grant('staff', 'submit', uuid(3)), grant('peer', 'new-grant', uuid(3))])
    ).not.toBe(baseline);
  });

  it('preserves timestamp equality down to a microsecond', async () => {
    const branch = (created: string, updated: string) => [
      row('branches', { created_at: created, updated_at: updated }),
    ];
    const at = '2027-01-01T00:00:01.000001';
    const same = '2027-01-01T00:00:02.000001';
    const baseline = await fingerprint(branch(at, at));
    expect(await fingerprint(branch(same, same))).toBe(baseline);
    expect(await fingerprint(branch(at, '2027-01-01T00:00:01.000002'))).not.toBe(baseline);
  });

  it('does not merge assignment IDs for null and literal company source keys', async () => {
    const grants = [
      grant('peer', 'null-id', uuid(1), null),
      grant('peer', 'company-id', uuid(2), 'company'),
    ];
    const receipt = (assignment_id: string) => row('membership_import_receipts', { assignment_id });
    expect(await fingerprint([...grants, receipt('null-id')])).not.toBe(
      await fingerprint([...grants, receipt('company-id')])
    );
  });

  it('distinguishes fixture IDs from literal alias text and canonicalizes object keys', async () => {
    const fields = (actor: string) => row('audit_log', { actor_id: actor });
    expect(await fingerprint([fields('staff')])).not.toBe(await fingerprint([fields('@staff')]));
    expect(await fingerprint([fields('staff')])).not.toBe(
      await fingerprint([fields('@seed:staff')])
    );
    expect(await fingerprint([row('audit_log', { metadata: { é: 1, é: 2 } })])).toBe(
      await fingerprint([row('audit_log', { metadata: { é: 2, é: 1 } })])
    );
  });

  it('compares the persisted upload key against the key the fixture used', async () => {
    const seed = (key: string, storedKey = key, listId = uuid(10)) =>
      fingerprint(
        [
          row('membership_import_lists', { id: listId, upload_key: storedKey }),
          row('membership_import_rows', { id: uuid(11), list_id: listId, source_row: 1 }),
          row('membership_import_receipts', {
            id: uuid(12),
            list_id: listId,
            operation: 'submit',
            operation_key: storedKey,
          }),
        ],
        { listId, key }
      );
    const baseline = await seed(uuid(13));
    expect(await seed(uuid(14), uuid(14), uuid(15))).toBe(baseline);
    expect(await seed(uuid(13), uuid(14))).not.toBe(baseline);
  });

  it('preserves the submission timestamp across the committed list, receipt and audit', async () => {
    const seed = (at: string, auditedAt = at) =>
      fingerprint(
        [
          row('membership_import_lists', {
            id: uuid(10),
            submitted_at: at + '+00:00',
            verified_at: at + '+00:00',
          }),
          row('membership_import_receipts', {
            id: uuid(11),
            list_id: uuid(10),
            operation: 'submit',
            occurred_at: at + '+00:00',
          }),
          row('audit_log', { id: uuid(11), entity_id: uuid(10), created_at: auditedAt }),
        ],
        { listId: uuid(10), key: uuid(12) }
      );
    const baseline = await seed('2027-01-01T00:00:01.000001');
    expect(await seed('2027-01-01T00:00:02.000001')).toBe(baseline);
    expect(await seed('2027-01-01T00:00:01.000001', '2027-01-01T00:00:01.000002')).not.toBe(
      baseline
    );
  });
});

async function summary(second: Place, answer: string, lastFixture?: string) {
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  vi.stubEnv('WP18_RLS_FINGERPRINT', 'all');
  const timings = timing.startTimings();
  let opened = 0;
  let output: unknown;
  try {
    await timing.timedGroup('matrix', 'named/staff/submit/own+replace', () =>
      runMatrix(
        () =>
          timing.timedPhase(
            'fixture',
            () =>
              new Promise<MatrixCell>(resolve => {
                const current = ++opened;
                const fingerprint = current === 6 ? lastFixture : 'seed';
                if (fingerprint && timing.wantsFixtureSample())
                  timing.recordFixture({ fingerprint, tables: { tenants: 1 } });
                let fired = 0;
                resolve({
                  ask() {
                    return Promise.resolve({
                      ok: true,
                      value: current === 6 ? answer : 'unchanged',
                    });
                  },
                  change: () => Promise.resolve(),
                  schedule(marks) {
                    fired = marks.length;
                  },
                  fired: () => fired,
                  late: () => Number(current === 6),
                  receipts() {
                    return Promise.resolve({ own: 0, all: 0, twice: false, state: 'pending' });
                  },
                  faults: () => [],
                });
              })
          ),
        { keyed: false, writes: false },
        {
          from: [],
          during: ['own', 'replace'],
          pairs: [
            [1, 2],
            [1, second],
          ],
        }
      )
    );
  } finally {
    timings.finish();
    output = spy.mock.calls[0]?.[0];
    vi.unstubAllEnvs();
    spy.mockRestore();
  }
  const { phases, ms, ...comparison } = JSON.parse(String(output));
  return comparison;
}

describe('WP18 ordered cell comparison', () => {
  it.each([
    [4, 'answer', 'later fixture'],
    [3, 'new answer', 'later fixture'],
    [3, 'answer', 'changed fixture'],
  ])(
    'sees a changed boundary, answer or later fixture (%s, %s, %s)',
    async (place, answer, fixture) => {
      const baseline = await summary(3, 'answer', 'later fixture');
      expect(baseline.comparison).toMatch(/^[a-f0-9]{64}$/u);
      expect(await summary(3, 'answer', 'later fixture')).toEqual(baseline);
      expect(await summary(place, answer, fixture)).not.toEqual(baseline);
    }
  );

  it('omits a group hash when any cell fixture is missing', async () => {
    expect(await summary(3, 'answer')).not.toHaveProperty('comparison');
  });
});
