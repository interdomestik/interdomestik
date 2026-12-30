import type { TenantTransaction } from '@interdomestik/database';
import {
  notificationDeliveryOutcomes,
  userLocalePreferences,
} from '@interdomestik/database/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deliverAuthMail } from './auth-delivery';
import type { EmailTransport } from './email-transport';
import {
  projectDeliveryOutcomes,
  reserveDeliveryOutcome,
} from './notification-deliveries/outcomes';

type Outcome = typeof notificationDeliveryOutcomes.$inferSelect;
type OutcomeUpdate = {
  state: Outcome['state'];
  leaseToken?: string;
  finishLease?: string | null;
} & Partial<Pick<Outcome, 'causeCode'>>;

const provider = vi.hoisted(() => ({
  sendMail: vi.fn(),
  createTransport: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock('nodemailer', () => ({ createTransport: provider.createTransport }));
vi.mock('@interdomestik/database', () => ({ insertDeliveryOutcomeReservation: insertReservation }));
vi.mock('@interdomestik/database/db', () => ({
  assertRlsConnectionRoleReady: () => Promise.resolve(),
  dbRls: { transaction: runTransaction },
}));

const recipient = 'member@example.test';
const scope = { tenantId: 'tenant_ks', subject: 'member-1', id: 'credential-mail' };
const expired = { state: 'skipped', causeCode: 'expired' };
const sent = { state: 'sent', causeCode: null };
const transports = ['smtp', 'resend'] as const;
let row: Outcome | undefined;
let authorizedAt: number;
let dispatchAt: number;
const finish = vi.fn<(at: number, update: OutcomeUpdate) => void>();

function insertReservation(_tx: unknown, identity: Pick<Outcome, 'id' | 'kind' | 'channel'>) {
  if (row) return undefined;
  row = {
    ...identity,
    tenantId: scope.tenantId,
    state: 'reserved',
    causeCode: null,
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    finishedAt: null,
    leaseToken: null,
    finishLease: null,
    leaseUntil: null,
  };
  return row;
}

function updateRow(update: OutcomeUpdate) {
  if (!row) return [];
  if (update.state === 'dispatching') {
    vi.setSystemTime(authorizedAt);
    row = {
      ...row,
      state: 'dispatching',
      attempts: 1,
      leaseToken: update.leaseToken ?? null,
      leaseUntil: new Date(authorizedAt + 120_000).toISOString(),
      updatedAt: new Date(authorizedAt).toISOString(),
    };
    return [{ id: row.id, authorizedAt: row.updatedAt }];
  }
  finish(Date.now(), update);
  if (
    row.state !== 'dispatching' ||
    update.finishLease !== row.leaseToken ||
    Date.now() >= Date.parse(row.leaseUntil ?? '')
  ) {
    throw new Error('Invalid outcome transition or lease proof');
  }
  row = {
    ...row,
    state: update.state,
    causeCode: update.causeCode ?? null,
    finishedAt: new Date().toISOString(),
    leaseToken: null,
    leaseUntil: null,
  };
  return [row];
}

function storage() {
  return {
    execute: () => Promise.resolve([]),
    select: () => ({
      from: (table: unknown) => ({
        where: () => {
          const rows = row ? [row] : [];
          const selected = table === userLocalePreferences ? [{ locale: 'sq' }] : rows;
          return Object.assign(Promise.resolve(selected), {
            for: () => Promise.resolve(rows),
            orderBy: () => ({ limit: () => Promise.resolve(expiredDispatches(rows)) }),
          });
        },
      }),
    }),
    update: () => ({
      set: (update: OutcomeUpdate) => ({
        where: () => ({ returning: () => Promise.resolve(updateRow(update)) }),
      }),
    }),
  } as unknown as TenantTransaction;
}

function expiredDispatches(rows: Outcome[]) {
  return rows.filter(
    record => record.state === 'dispatching' && Date.parse(record.updatedAt) + 120_000 <= Date.now()
  );
}

async function runTransaction<T>(work: (tx: TenantTransaction) => Promise<T>) {
  const result = await work(storage());
  if (result && typeof result === 'object' && 'authorizedAt' in result) {
    vi.setSystemTime(dispatchAt);
  }
  return result;
}

function moveClockDuringPreparation(transport: EmailTransport, now: number) {
  if (transport === 'smtp') {
    provider.createTransport.mockImplementationOnce(() => {
      vi.setSystemTime(now);
      return { sendMail: provider.sendMail };
    });
    return;
  }
  const stringify = JSON.stringify;
  vi.spyOn(JSON, 'stringify').mockImplementationOnce((value: unknown) => {
    vi.setSystemTime(now);
    return stringify(value);
  });
}

async function deliver(kind: 'password_reset' | 'activation' = 'password_reset') {
  const reservation =
    kind === 'activation'
      ? await reserveDeliveryOutcome(storage(), {
          id: scope.id,
          kind,
          channel: 'email',
        })
      : undefined;
  if (reservation && !reservation.inserted) throw new Error('Expected an activation reservation');
  return deliverAuthMail({
    scope: { ...scope, kind },
    email: recipient,
    expiresAt: 3_600_000,
    reservation: reservation?.reservation,
    render: () => ({ subject: 'Credential mail', html: '<p>Credential</p>', text: 'Credential' }),
  });
}

describe.each(transports)('auth delivery absolute provider deadline via %s', transport => {
  const send = transport === 'smtp' ? provider.sendMail : provider.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    row = undefined;
    authorizedAt = dispatchAt = 294_999;
    vi.resetAllMocks();
    vi.stubEnv('INTERDOMESTIK_AUTOMATED', '0');
    vi.stubEnv('PLAYWRIGHT', '0');
    vi.stubEnv('INTERDOMESTIK_DEPLOY_ENV', 'production');
    vi.stubEnv('SMTP_HOST', transport === 'smtp' ? 'localhost' : '');
    vi.stubEnv('RESEND_API_KEY', 'mock-key');
    vi.stubGlobal('fetch', provider.fetch);
    provider.createTransport.mockReturnValue({ sendMail: provider.sendMail });
    provider.sendMail.mockResolvedValue({ accepted: [recipient], rejected: [] });
    provider.fetch.mockImplementation(() => Promise.resolve(Response.json({ id: 'receipt' })));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([295_000, 300_000])('(a) skips reset mail at %i ms', async now => {
    moveClockDuringPreparation(transport, now);
    await expect(deliver()).resolves.toBe('failed');
    expect(Date.now()).toBe(now);
    expect(send).not.toHaveBeenCalled();
    expect(row).toMatchObject(expired);
  });

  it.each([295_000, 300_000])('(b) skips reserved activation mail at %i ms', async now => {
    moveClockDuringPreparation(transport, now);
    await expect(deliver('activation')).resolves.toBe('failed');
    expect(Date.now()).toBe(now);
    expect(send).not.toHaveBeenCalled();
    expect(row).toMatchObject(expired);
  });

  it('(c) skips at the nearer lease deadline while the lease is open', async () => {
    authorizedAt = 0;
    dispatchAt = 114_999;
    moveClockDuringPreparation(transport, 115_000);
    await expect(deliver()).resolves.toBe('failed');
    expect(Date.now()).toBe(115_000);
    expect(send).not.toHaveBeenCalled();
    expect(row).toMatchObject(expired);
  });

  it('(c) holds at the lease end and projects finish_missing', async () => {
    authorizedAt = 0;
    dispatchAt = 114_999;
    const incident = vi.spyOn(console, 'error').mockImplementation(() => {});
    moveClockDuringPreparation(transport, 120_000);
    await expect(deliver()).resolves.toBe('held');
    expect(Date.now()).toBe(120_000);
    expect(send).not.toHaveBeenCalled();
    expect(row).toMatchObject({ state: 'dispatching', causeCode: null });
    expect(finish).toHaveBeenCalledExactlyOnceWith(120_000, expect.objectContaining(expired));
    expect(incident).toHaveBeenCalledExactlyOnceWith('Auth mail delivery incident', {
      kind: 'password_reset',
      reason: 'finish_write_failed',
    });
    const projected = await projectDeliveryOutcomes(storage(), {
      status: 'unconfirmed',
      limit: 10,
    });
    expect(projected).toMatchObject([{ id: scope.id, cause: 'finish_missing', redrive: false }]);
  });

  it('(d) records non-send with a fresh grant after the old grant expires', async () => {
    moveClockDuringPreparation(transport, 300_001);
    await expect(deliver()).resolves.toBe('failed');
    expect(send).not.toHaveBeenCalled();
    expect(row).toMatchObject(expired);
    expect(finish).toHaveBeenCalledExactlyOnceWith(300_001, expect.objectContaining(expired));
  });

  it('(e) sends once when preparation ends one millisecond before sendBy', async () => {
    authorizedAt = dispatchAt = 294_998;
    moveClockDuringPreparation(transport, 294_999);
    await expect(deliver()).resolves.toBe('sent');
    expect(Date.now()).toBe(294_999);
    expect(send).toHaveBeenCalledOnce();
    expect(row).toMatchObject(sent);
  });
});
