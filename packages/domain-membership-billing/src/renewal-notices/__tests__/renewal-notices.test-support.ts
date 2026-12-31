import { createRequire } from 'node:module';
import { afterEach, expect, vi, type TestContext } from 'vitest';

import {
  scratchServerMissing,
  withPaymentPortDatabase,
} from '../../../../database/test/exchange-rates.fixture';
import type { RenewalNoticeJobDeps } from '../job';

export const mailTransports = ['smtp', 'resend'] as const;

export const tenantA = 'wp14-renewal-a';
export const tenantB = 'wp14-renewal-b';
export const DAY = 86_400_000;

export type RlsBody = Parameters<typeof withPaymentPortDatabase>[0];

/**
 * The body of one database-backed case: skipped without the scratch server, otherwise run in the
 * fixture. The test file calls `it(...)` itself and passes this as the test function.
 */
export function rlsRun(body: RlsBody) {
  return async (context: TestContext) => {
    if (process.env.BILLING_RLS_INTEGRATION !== '1') return context.skip();
    const skip = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (skip) return context.skip(skip);
    await withPaymentPortDatabase(body, undefined, 1);
  };
}

/** Registers the cleanup every case needs: stubbed globals and environment come back after each. */
export function restoreStubsAfterEach(extra: () => void = () => {}) {
  afterEach(() => {
    extra();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
}

export type Admin = Parameters<Parameters<typeof withPaymentPortDatabase>[0]>[0]['admin'];

const emailOf = (member: string) => `${member}@example.test`;

export async function seedMember(
  admin: Admin,
  tenant: string,
  member: string,
  periodEnd: Date | null,
  extra: { cancelAtPeriodEnd?: boolean } = {}
) {
  await admin`insert into tenants (id, name, legal_name, country_code)
    values (${tenant}, ${tenant}, ${tenant}, 'MK') on conflict (id) do nothing`;
  await admin`insert into "user" (id, tenant_id, name, email, "emailVerified", role, "createdAt", "updatedAt")
    values (${member}, ${tenant}, 'Synthetic member', ${emailOf(member)}, true, 'member', now(), now())`;
  await admin`insert into user_locale_preferences (user_id, tenant_id, locale)
    values (${member}, ${tenant}, 'sq')`;
  await admin`insert into subscriptions (id, tenant_id, user_id, status, plan_id, provider,
      current_period_end, cancel_at_period_end)
    values (${`sub-${member}`}, ${tenant}, ${member}, 'active', 'standard', 'cash',
      ${periodEnd?.toISOString() ?? null}::timestamp, ${extra.cancelAtPeriodEnd ?? false})`;
}

export async function openSwitch(admin: Admin, tenant: string) {
  await admin`insert into tenant_settings (id, tenant_id, category, key, value)
    values (${`ts-${tenant}`}, ${tenant}, 'communications', 'membership_renewal_notice',
      ${JSON.stringify({ enabled: true })}::jsonb)`;
}

export const notices = (admin: Admin) =>
  admin<
    {
      id: string;
      member_user_id: string;
      state: string;
      attempts: number;
      last_error_code: string | null;
      lease_token: string | null;
      next_attempt_at: string;
    }[]
  >`select id, member_user_id, state, attempts, last_error_code, lease_token, next_attempt_at
    from membership_renewal_notices order by member_user_id`;

export function deferred() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => {
    release = resolve;
  });
  return { promise, release };
}

export async function until(check: () => boolean | Promise<boolean>, timeoutMs = 20_000) {
  const end = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('condition not reached in time');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

/**
 * A fake mail provider. `statusFor(to)` picks the HTTP status per recipient; `hold()` makes every
 * call wait (after it started) until `release()`, to keep a send in flight; `onCall` runs inside
 * a call, after the authorization committed and before the answer.
 */
export function stubProvider(statusFor: (to: string) => number = () => 200) {
  const state = {
    statusFor,
    gate: null as ReturnType<typeof deferred> | null,
    onCall: null as (() => Promise<void>) | null,
    started: [] as string[],
  };
  const provider = vi.fn(async (_url: string, init: RequestInit) => {
    const to = JSON.parse(String(init.body)).to[0] as string;
    state.started.push(to);
    if (state.onCall) await state.onCall();
    if (state.gate) await state.gate.promise;
    const status = state.statusFor(to);
    return status === 200 ? Response.json({ id: 'provider-ref' }) : new Response('{}', { status });
  });
  vi.stubGlobal('fetch', provider);
  vi.stubEnv('RESEND_API_KEY', 'synthetic-test-key');
  vi.stubEnv('INTERDOMESTIK_AUTOMATED', '0');
  vi.stubEnv('PLAYWRIGHT', '0');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  return Object.assign(provider, {
    started: () => state.started,
    sentTo: () => provider.mock.calls.map(call => JSON.parse(String(call[1].body)).to[0] as string),
    hold: () => {
      state.gate = deferred();
    },
    release: () => {
      state.gate?.release();
      state.gate = null;
    },
    onCall: (hook: (() => Promise<void>) | null) => {
      state.onCall = hook;
    },
  });
}

/** Both provider receipts go through the real email adapter. */
export function stubAcceptedMail(transport: (typeof mailTransports)[number]) {
  const resend = stubProvider();
  if (transport === 'resend') {
    return Object.assign(resend, {
      prepareOnce: (prepare: () => void) => {
        const stringify = JSON.stringify;
        return vi.spyOn(JSON, 'stringify').mockImplementationOnce((value: unknown) => {
          prepare();
          return stringify(value);
        });
      },
    });
  }

  let onCall: (() => Promise<void>) | null = null;
  const sendMail = vi.fn(async ({ to }: { to: string }) => {
    if (onCall) await onCall();
    return { accepted: [to], rejected: [] };
  });
  const require = createRequire(import.meta.url);
  const fromAdapter = createRequire(require.resolve('@interdomestik/domain-communications/email'));
  const nodemailer = fromAdapter('nodemailer') as {
    createTransport: () => { sendMail: typeof sendMail };
  };
  const setup = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
  vi.stubEnv('SMTP_HOST', 'localhost');
  return Object.assign(sendMail, {
    sentTo: () => sendMail.mock.calls.map(([mail]) => mail.to),
    onCall: (hook: (() => Promise<void>) | null) => {
      onCall = hook;
    },
    prepareOnce: (prepare: () => void) =>
      setup.mockImplementationOnce(() => {
        prepare();
        return { sendMail };
      }),
  });
}

/** The lease token as the worker that claimed the notice remembers it (the owner may read it). */
export async function leaseOf(admin: Admin, id: string) {
  const [row] = await admin<{ token: string | null }[]>`
    select lease_token::text as token from membership_renewal_notices where id = ${id}`;
  return row.token;
}

/** Runs `change` with the guard trigger disabled, to stage a row state the worker never writes. */
export async function stageRow(admin: Admin, change: () => Promise<unknown>) {
  await admin.unsafe(
    'alter table membership_renewal_notices disable trigger membership_renewal_notice_guard'
  );
  try {
    await change();
  } finally {
    await admin.unsafe(
      'alter table membership_renewal_notices enable trigger membership_renewal_notice_guard'
    );
  }
}

export function jobDeps(now?: () => number, timeoutMs = 500): RenewalNoticeJobDeps {
  return {
    transport: 'resend',
    timeoutMs,
    finishReserveMs: 1000,
    ...(now ? { now } : {}),
    supportEmail: 'support@example.test',
    formatDate: date => date.toISOString().slice(0, 10),
    renewUrl: () => 'https://example.test/sq/member/membership',
  };
}

/** Drizzle wraps the database error; the denial reason is on its cause. */
export async function expectDenied(attempt: Promise<unknown>, reason: RegExp) {
  const error = (await attempt.then(
    () => null,
    caught => caught
  )) as { message: string; cause?: { message?: string } } | null;
  expect(error, 'the statement should have been refused').not.toBeNull();
  expect(`${error?.cause?.message ?? ''} ${error?.message ?? ''}`).toMatch(reason);
}
