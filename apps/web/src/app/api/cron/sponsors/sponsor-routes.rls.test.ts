// @vitest-environment node

import { expect, it, vi } from 'vitest';

import { withPaymentPortDatabase } from '../../../../../../../packages/database/test/exchange-rates.fixture';
import { seedSponsorScope } from '../../../../../../../packages/database/test/sponsor-test-fixture';
import {
  verifyHourlyCron,
  type SendEmailOutcome,
} from './__tests__/sponsor-hourly-cron.test-support';
import { verifyOptOut } from './__tests__/sponsor-public-opt-out.test-support';
import {
  addTerm,
  assertRestrictedConnection,
  CRON_BEARER,
  grantSponsorRuntimeAccess,
  readRouteClock,
  ROSTER_SECRET,
} from './__tests__/sponsor-routes.test-support';

const sendEmailOutcome = vi.hoisted(() => vi.fn<SendEmailOutcome>());
vi.mock('@interdomestik/domain-communications/email', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/domain-communications/email')>()),
  configuredEmailTransports: () => ['resend'] as const,
  isEmailSuppressed: () => false,
  sendEmail: vi.fn(() => Promise.reject(new Error('Unexpected legacy mail handoff'))),
  sendEmailOutcome,
}));

const acceptAtOpenDeadline: SendEmailOutcome = (
  _transport,
  _recipient,
  _template,
  { deadlineMs, deadlineNow, canDispatch }
) => {
  if (deadlineMs === undefined || !deadlineNow || !canDispatch)
    throw new Error('Missing sponsor handoff deadline');
  const remaining = deadlineMs - deadlineNow();
  expect(remaining).toBeGreaterThan(0);
  expect(remaining).toBeLessThanOrEqual(595_000); // The ten-minute DB lease reserves five seconds.
  const clock = vi.spyOn(performance, 'now');
  try {
    clock.mockReturnValue(deadlineMs - 1);
    expect(deadlineNow()).toBe(deadlineMs - 1);
    expect(canDispatch()).toBe(true);
    clock.mockReturnValue(deadlineMs);
    expect(canDispatch()).toBe(false);
  } finally {
    clock.mockRestore();
  }
  return Promise.resolve({ ok: true, transport: 'resend' });
};

it(
  'runs the hourly sponsor cron and public opt-out handlers under the runtime RLS role',
  { skip: process.env.REQUIRE_RLS_INTEGRATION !== '1', timeout: 60_000 },
  async () => {
    const adminUrl = process.env.E2E_DATABASE_URL;
    if (!adminUrl) throw new Error('E2E_DATABASE_URL is required for the sponsor route RLS proof');
    vi.stubEnv('DATABASE_URL', adminUrl);
    vi.stubEnv('CRON_SECRET', CRON_BEARER);
    vi.stubEnv('SPONSOR_ROSTER_SECRET', ROSTER_SECRET);
    try {
      await withPaymentPortDatabase(
        async ({ admin }) => {
          await grantSponsorRuntimeAccess(admin);
          // The mail adapter admits deployed tenant IDs. The scratch journal seeds MK and KS.
          const scope = await seedSponsorScope(admin, 'tenant_al');
          const clock = await readRouteClock(admin);
          const liveTerm = await addTerm(admin, scope, clock.day(-1), clock.liveEnd);
          await assertRestrictedConnection(admin, scope);
          sendEmailOutcome.mockImplementation(acceptAtOpenDeadline);
          // Only the hourly trigger and public expiry boundary use this application clock.
          vi.useFakeTimers({ toFake: ['Date'] });
          vi.setSystemTime(clock.hourlyNow);
          try {
            const otherSponsorEntry = await verifyHourlyCron(
              admin,
              scope,
              liveTerm,
              clock,
              sendEmailOutcome
            );
            await verifyOptOut(admin, scope, otherSponsorEntry, clock);
          } finally {
            vi.useRealTimers();
          }
        },
        undefined,
        1
      );
    } finally {
      vi.unstubAllEnvs();
    }
  }
);
