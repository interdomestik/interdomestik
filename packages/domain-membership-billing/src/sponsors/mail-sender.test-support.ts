import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { QueryPromise, type SQL } from 'drizzle-orm';
import { afterEach, beforeEach, vi } from 'vitest';
import type { PreparedMail, SponsorMailDeps } from './mail-sender';

type Row = Record<string, unknown>;
class MailQuery extends QueryPromise<unknown[]> {
  constructor(private readonly read: () => unknown[] | Promise<unknown[]>) {
    super();
  }

  execute() {
    return Promise.resolve().then(this.read);
  }
}

const fake = vi.hoisted(() => ({
  rows: [] as unknown[][],
  answerSelect: undefined as
    | ((columns: Row | undefined, params: unknown[], lock?: string) => unknown[] | undefined)
    | undefined,
  answerWrite: undefined as ((values: Row) => unknown[] | Promise<unknown[]>) | undefined,
  answerClock: undefined as
    ((query: { sql: string; params: unknown[] }, filters: unknown[]) => unknown[]) | undefined,
  afterCommit: undefined as (() => void) | undefined,
  predicates: [] as unknown[],
  locks: [] as unknown[],
  writes: [] as Row[],
  inTransaction: false,
}));
vi.mock('@interdomestik/database/tenant-authority', async importOriginal => {
  const actual = await importOriginal<typeof import('@interdomestik/database/tenant-authority')>();
  return {
    ...actual,
    readTenantAuthority: (value: Parameters<typeof actual.readTenantAuthority>[0]) => ({
      ...actual.readTenantAuthority(value),
      purpose: 'scheduled-work',
    }),
  };
});
vi.mock('@interdomestik/database/tenant-authority-context', () => {
  const chain = (read: (params: unknown[], lock?: string) => unknown[] | Promise<unknown[]>) => {
    let condition: unknown;
    let lock: string | undefined;
    const query = Object.assign(new MailQuery(() => read(sqlValue(condition).params, lock)), {
      from: () => query,
      innerJoin: () => query,
      leftJoin: () => query,
      where: (value: unknown) => {
        condition = value;
        fake.predicates.push(value);
        return query;
      },
      orderBy: () => query,
      limit: () => query,
      for: (strength: string, config: unknown) => {
        lock = strength;
        fake.locks.push([strength, config]);
        return query;
      },
      returning: () => query,
    });
    return query;
  };
  return {
    withTenantAuthority: async (_authority: unknown, work: (tx: unknown) => Promise<unknown>) => {
      fake.inTransaction = true;
      try {
        return await work({
          select: (columns?: Row) => chain((params, lock) => selectRows(columns, params, lock)),
          update: () => ({
            set: (values: Row) => {
              fake.writes.push(values);
              return chain(() => fake.answerWrite?.(values) ?? defaultWrite(values));
            },
          }),
          insert: () => ({ values: () => Promise.resolve([]) }),
          execute: () => Promise.resolve([]),
        });
      } finally {
        fake.inTransaction = false;
        fake.afterCommit?.();
      }
    },
  };
});

export const now = new Date('2027-01-01T00:00:00.000Z');
export const lease = { id: 'm1', leaseUntil: '2027-01-01 00:10:00.123456+00' };
let authority: TenantAuthority;
export const getAuthority = (): TenantAuthority => authority;
export const accepted = { ok: true, transport: 'smtp' } as const;
export const refused = {
  ok: false,
  code: 'smtp_pre_acceptance',
  retryable: true,
  detail: 'private',
} as const;
export const elapsed = {
  ok: false,
  code: 'transport_deadline_elapsed',
  retryable: false,
  detail: 'private',
} as const;

function defaultWrite(values: Row) {
  if (values.state === 'failed' && values.lastErrorCode === 'lease_expired') return [];
  return [lease];
}

function selectRows(columns: Row | undefined, params: unknown[], lock?: string) {
  if (columns?.remaining) {
    const query = sqlValue(columns.remaining);
    return fake.answerClock?.(query, params) ?? [{ remaining: 60_000, rosterFirst: false }];
  }
  if (columns?.at) {
    return fake.answerClock?.(sqlValue(columns.at), params) ?? [{ at: new Date().toISOString() }];
  }
  if (columns?.isolation) {
    return (
      fake.answerClock?.(sqlValue(columns.isolation), params) ?? [{ isolation: 'read committed' }]
    );
  }
  return fake.answerSelect?.(columns, params, lock) ?? fake.rows.shift() ?? [];
}

export function deps(): SponsorMailDeps {
  return {
    secret: 'x'.repeat(32),
    locale: 'en',
    appUrl: 'https://tenant.example/',
    supportEmail: 'help@example.test',
    formatDate: date => date.toISOString(),
    hasCredential: vi.fn(() => Promise.resolve(false)),
    sendMail: vi.fn(() => Promise.resolve(accepted)),
    sendActivation: vi.fn(() => Promise.resolve('unsent' as const)),
    reportError: vi.fn(),
  };
}

export function mail(overrides: Partial<PreparedMail> = {}): PreparedMail {
  return {
    locale: 'en',
    kind: 'sponsor_notice',
    entryId: 'e1',
    recipient: 'current@example.test',
    firstName: 'Ana',
    companyName: 'Company',
    entityName: 'Controller',
    start: now,
    end: new Date('2028-01-01'),
    check: { send: true },
    retentionDeadline: null,
    ...overrides,
  };
}

type MailSeed = {
  row?: Row;
  claimedLease?: typeof lease;
  entry?: Row | null;
  account?: Row | null;
  locale?: string;
  coverage?: Row[];
  intent?: Row | null;
  localeError?: () => never;
  second?: boolean;
};

function seededEntry(entry: MailSeed['entry']) {
  if (entry === null) return [];
  return [
    {
      entry: { id: 'e1', userId: 'u1', ...entry },
      effectiveEnd: '2028-01-01T00:00:00.000Z',
      termEnd: '2028-01-01T00:00:00.000Z',
      firstName: 'Ana',
      companyName: 'Company',
      entityName: 'Controller',
      ...(entry?.target as Row | undefined),
    },
  ];
}

function seededRecipientRows(columns: Row | undefined, options: MailSeed) {
  if (columns?.effectiveEnd) return seededEntry(options.entry);
  if (columns?.email)
    return options.account === null ? [] : [options.account ?? { email: 'current@example.test' }];
  if (columns?.subscription) return options.coverage ?? [];
  if (columns?.locale) {
    if (options.localeError) return options.localeError();
    return options.locale ? [{ locale: options.locale }] : [];
  }
}

export function seedMail(options: MailSeed = {}) {
  const claimedLease = options.claimedLease ?? lease;
  const row = {
    id: claimedLease.id,
    kind: 'opt_out_confirmation',
    rosterEntryId: 'e1',
    attempts: 1,
    ...options.row,
  };
  const ids = options.second ? [claimedLease, { ...claimedLease, id: 'm2' }] : [claimedLease];
  fake.answerWrite = values => (values.state === 'claimed' ? ids : defaultWrite(values));
  fake.answerSelect = (columns, params) => {
    const recipientRows = seededRecipientRows(columns, options);
    if (recipientRows !== undefined) return recipientRows;
    if (columns?.id && params.includes('queued')) return ids;
    if (columns?.id && params.includes('i1')) return options.intent ? [options.intent] : [];
    if (columns?.admitted) return [{ row, admitted: true }];
    if (!columns) return params.includes('m2') ? [] : [row];
    return [];
  };
}

export function seedActivation(end: Date, attempts = 1) {
  const termStart = '2026-12-01T00:00:00.000Z';
  const entry = {
    id: 'e1',
    termId: 't1',
    userId: 'u1',
    conflictDecision: 'accepted',
    revokedAt: null,
    optedOutAt: null as string | null,
    startsAt: termStart,
    outcome: 'seated',
  };
  seedMail({
    row: { kind: 'activation', attempts },
    entry,
    coverage: [
      {
        userId: 'u1',
        entry,
        term: {
          id: 't1',
          sponsorId: 's1',
          termStart,
          termEnd: end.toISOString(),
          terminatedEffectiveAt: null,
          planId: 'p1',
          planKey: 'standard',
          legalEntityId: 'entity',
        },
        paidUntil: null,
        approvedDecisionId: 'r1',
        subscription: null,
      },
    ],
  });
  return entry;
}

export const sqlValue = (value: unknown) =>
  value ? new PgDialect().sqlToQuery(value as SQL) : { sql: '', params: [] };
export const sqlQueries = () => fake.predicates.map(sqlValue);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  vi.setSystemTime(now);
  authority = mintTestTenantAuthority('tenant-1');
  fake.rows = [];
  fake.answerSelect = undefined;
  fake.answerWrite = undefined;
  fake.answerClock = undefined;
  fake.afterCommit = undefined;
  fake.predicates = [];
  fake.locks = [];
  fake.writes = [];
  fake.inTransaction = false;
});
afterEach(() => vi.useRealTimers());

export { fake };
