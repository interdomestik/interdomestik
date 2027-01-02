import { afterEach, expect, it, vi } from 'vitest';
import {
  fake,
  getAuthority,
  lease,
  now,
  seedMail,
} from '../../../../../../../packages/domain-membership-billing/src/sponsors/mail-sender.test-support';
import { runSponsorMailOutbox } from '@interdomestik/domain-membership-billing/sponsors/mail-sender';
import { sponsorMailDeps } from './_mail';

const edge = vi.hoisted(() => ({ smtpSetup: vi.fn(), smtp: vi.fn(), resend: vi.fn() }));
vi.mock('@interdomestik/domain-membership-billing/sponsors/roster-crypto', () => ({
  readSponsorRosterSecret: () => 'synthetic-fixture-secret',
}));
vi.mock('@interdomestik/domain-membership-billing/sponsors/sponsor-jobs', () => ({
  sponsorCredentialCheck: () => vi.fn(),
}));
vi.mock('@/lib/member-activation-invite', () => ({ sendSponsorActivationInvite: vi.fn() }));
vi.mock(
  '../../../../../../../packages/domain-communications/src/sign-in-otp-email',
  async original => ({
    ...(await original<
      typeof import('../../../../../../../packages/domain-communications/src/sign-in-otp-email')
    >()),
    smtpTransport: () => {
      edge.smtpSetup();
      return { sendMail: edge.smtp };
    },
  })
);

const recipient = 'current@example.test';
const dbEpoch = Date.parse('2027-01-01T00:00:00Z');

function stallProviderSetup(transport: 'smtp' | 'resend', delay: number) {
  const stall = () => vi.advanceTimersByTime(delay);
  if (transport === 'smtp') {
    edge.smtpSetup.mockImplementation(stall);
    return;
  }
  const json = JSON.stringify;
  vi.spyOn(JSON, 'stringify').mockImplementation((value: unknown) => {
    if (value && typeof value === 'object' && 'html' in value && 'to' in value) stall();
    return json(value);
  });
}

function configureProvider(transport: 'smtp' | 'resend', delay: number) {
  vi.resetAllMocks();
  vi.stubEnv('BETTER_AUTH_URL', 'http://ida.localhost:3000');
  vi.stubEnv('INTERDOMESTIK_DEPLOY_ENV', '');
  vi.stubEnv('INTERDOMESTIK_AUTOMATED', '');
  vi.stubEnv('PLAYWRIGHT', '');
  vi.stubEnv('RESEND_API_KEY', 'synthetic-fixture-key');
  vi.stubEnv('SMTP_HOST', transport === 'smtp' ? '127.0.0.1' : '');
  edge.smtp.mockResolvedValue({ accepted: [recipient], rejected: [] });
  edge.resend.mockResolvedValue({ ok: true, json: () => Promise.resolve({ id: 'receipt' }) });
  vi.stubGlobal('fetch', edge.resend);
  stallProviderSetup(transport, delay);
  return transport === 'smtp' ? edge.smtp : edge.resend;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function seedCutoff(limit: 'roster' | 'lease' | 'term' | 'authority' | 'scope') {
  const term = limit === 'term';
  const leaseEnd = new Date(dbEpoch + 9_000).toISOString();
  seedMail({
    row: { kind: term ? 'renewal_notice' : 'opt_out_confirmation' },
    entry: {
      target: {
        effectiveEnd: new Date(dbEpoch + 4_000).toISOString(),
        termEnd: term ? new Date(dbEpoch + 4_000).toISOString() : '2026-01-01T00:01:00.000Z',
      },
    },
    claimedLease: limit === 'lease' ? { ...lease, leaseUntil: leaseEnd } : lease,
  });
  if (limit === 'authority') vi.setSystemTime(dbEpoch + 3_600_000 - 5_000 - 4_000);
  fake.answerClock = ({ sql, params }, filters) => {
    if (sql.includes('transaction_isolation')) return [{ isolation: 'read committed' }];
    const at = dbEpoch + performance.now();
    if (!sql.includes('::float8')) return [{ at: new Date(at).toISOString() }];
    const [source, roster] = params.map(value =>
      value === 'infinity' ? Infinity : Date.parse(String(value))
    );
    const leaseEnd = Date.parse(String(filters[2])) - 5_000;
    const end = Math.min(source, roster, leaseEnd);
    return [{ remaining: end - at, rosterFirst: end === roster }];
  };
}

const cases = [
  ['roster', 19_999, 'sent'],
  ['roster', 20_000, 'expired'],
  ['roster', 60_000, 'aged_mail'],
  ['roster', 60_001, 'aged_mail'],
  ['lease', 4_000, 'expired'],
  ['term', 4_000, 'expired'],
  ['authority', 4_000, 'expired'],
  ['scope', 4_000, 'expired'],
] as const;

it.each(
  (['smtp', 'resend'] as const).flatMap(transport =>
    cases.map(([limit, delay, outcome]) => ({ transport, limit, delay, outcome }))
  )
)(
  'settles $transport $limit at $delay ms as $outcome',
  async ({ transport, limit, delay, outcome }) => {
    const provider = configureProvider(transport, delay);
    seedCutoff(limit);
    const authority = getAuthority();
    const deps = sponsorMailDeps('tenant_ks', authority);
    if (!deps) throw new Error('Missing sponsor mail adapter');
    if (limit === 'scope') {
      const send = deps.sendMail;
      deps.sendMail = (to, mail, handoff) =>
        send(to, mail, {
          ...handoff,
          canSend: () => performance.now() < 4_000 && handoff.canSend(),
        });
    }
    const state = outcome === 'sent' ? 'sent' : 'skipped';
    await expect(runSponsorMailOutbox(authority, deps, { now, limit: 1 })).resolves.toEqual({
      claimed: 1,
      outcomes: { [state]: 1 },
    });
    expect(fake.writes.at(-1)).toMatchObject({
      state,
      lastErrorCode: outcome === 'sent' ? null : outcome,
    });
    expect(provider).toHaveBeenCalledTimes(Number(outcome === 'sent'));
    expect(transport === 'smtp' ? edge.resend : edge.smtp).not.toHaveBeenCalled();
  }
);
