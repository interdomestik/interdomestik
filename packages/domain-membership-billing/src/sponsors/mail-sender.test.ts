import { describe, expect, it, vi } from 'vitest';
import { deps, fake, getAuthority, lease, mail, now, sqlQueries } from './mail-sender.test-support';
import { claimDueMail, finishMail } from './mail-outbox';
import { deliverSponsorMail, runSponsorMailOutbox, sponsorMailInput } from './mail-sender';
import { optOutToken } from './roster-crypto';

describe('mail lease and completion', () => {
  it('claims queued due and expired leases with SKIP LOCKED and one batched increment', async () => {
    fake.rows.push([{ id: 'm1' }, { id: 'm2' }]);
    expect(await claimDueMail(getAuthority(), now, 2)).toEqual(['m1', 'm2']);
    expect(fake.locks).toEqual([['update', { skipLocked: true }]]);
    expect(fake.writes).toHaveLength(1);
    expect(fake.writes[0]).toMatchObject({
      state: 'claimed',
      leaseUntil: '2027-01-01T00:10:00.000Z',
    });
    const [select, update] = sqlQueries();
    expect(select?.sql).toContain('"next_attempt_at" <=');
    expect(select?.sql).toContain('"lease_until" <');
    expect(select?.params).toEqual([
      'tenant-1',
      'queued',
      now.toISOString(),
      'claimed',
      now.toISOString(),
    ]);
    expect(update?.params).toEqual(['tenant-1', 'm1', 'm2']);
    expect(await claimDueMail(getAuthority(), now, 0)).toEqual([]);
  });

  it('fences both the completion read and write by tenant, id, claimed state and exact lease', async () => {
    fake.rows.push([{ attempts: 2 }]);
    expect(await finishMail(getAuthority(), lease, { state: 'sent' }, now)).toBe('sent');
    for (const query of sqlQueries())
      expect(query.params).toEqual(['tenant-1', 'm1', 'claimed', lease.leaseUntil]);
    expect(fake.writes[0]).toMatchObject({
      state: 'sent',
      terminalAt: now.toISOString(),
      leaseUntil: null,
    });
    fake.writes = [];
    expect(await finishMail(getAuthority(), lease, { state: 'sent' }, now)).toBe('lease_lost');
    expect(fake.writes).toEqual([]);
  });
});

describe('mail delivery', () => {
  it('passes controller, dates and derived opt-out URL using the tenant origin', async () => {
    const d = deps();
    expect(sponsorMailInput(mail(), d)).toMatchObject({
      entityName: 'Controller',
      startDate: now.toISOString(),
      // The cover stops at the start of 1 January, so the mail names 31 December.
      termEnd: '2027-12-31T12:00:00.000Z',
      optOutUrl: `https://tenant.example/en/sponsor/opt-out/${optOutToken(d.secret, 'e1')}`,
      loginUrl: 'https://tenant.example/en/login',
    });
    expect(await deliverSponsorMail(mail(), d)).toEqual({ state: 'sent' });
    expect(d.sendMail).toHaveBeenCalledWith(
      'current@example.test',
      expect.objectContaining({
        kind: 'sponsor_notice',
        entityName: 'Controller',
        companyName: 'Company',
        startDate: now.toISOString(),
        optOutUrl: `https://tenant.example/en/sponsor/opt-out/${optOutToken(d.secret, 'e1')}`,
        loginUrl: 'https://tenant.example/en/login',
      }),
      expect.any(Function)
    );
  });

  it('names the last covered day in the notice before the end', () => {
    const notice = mail({ kind: 'renewal_notice', end: new Date('2028-03-31T22:00:00Z') });
    expect(sponsorMailInput(notice, deps())).toMatchObject({
      kind: 'renewal_notice',
      termEnd: '2028-03-31T12:00:00.000Z',
    });
  });

  it.each([
    ['', '/en/pricing'],
    ['/', '/en/pricing'],
    ['///', '/en/pricing'],
    ['https://tenant.example', 'https://tenant.example/en/pricing'],
    ['https://tenant.example///', 'https://tenant.example/en/pricing'],
    ['https://tenant.example/a//b/', 'https://tenant.example/a//b/en/pricing'],
    ['https://tenant.example/\n', 'https://tenant.example/\n/en/pricing'],
    ['https://tenant.example' + '/'.repeat(50_000), 'https://tenant.example/en/pricing'],
  ])('preserves URL content while removing trailing slashes: %s', (appUrl, offerUrl) => {
    expect(sponsorMailInput(mail({ kind: 'membership_end_offer' }), { ...deps(), appUrl })).toEqual(
      expect.objectContaining({ offerUrl })
    );
  });

  it("writes texts, dates and links in the recipient's language, not the tenant's", async () => {
    const d = deps();
    d.formatDate = (date, locale) => `${locale} ${date.getUTCFullYear()}`;
    expect(await deliverSponsorMail(mail({ locale: 'mk' }), d)).toEqual({ state: 'sent' });
    expect(d.sendMail).toHaveBeenCalledExactlyOnceWith(
      'current@example.test',
      expect.objectContaining({
        locale: 'mk',
        startDate: 'mk 2027',
        loginUrl: 'https://tenant.example/mk/login',
      }),
      expect.any(Function)
    );
  });

  // Activation is absent: it is the password-reset mail of the auth helper, not built here.
  it.each(
    (['mk', 'sq'] as const).flatMap(locale =>
      (
        [
          ['sponsor_notice', ['login', 'sponsor/opt-out/TOKEN']],
          ['handover_pending', []],
          ['handover_confirmed', []],
          ['renewal_notice', []],
          ['membership_end_offer', ['pricing']],
          ['opt_out_confirmation', []],
          ['foreign_account', []],
          ['not_eligible', []],
        ] as const
      ).map(([kind, pages]) => ({ locale, kind, pages }))
    )
  )("links the $kind mail to pages in the recipient's language: $locale", async row => {
    const d = deps();
    expect(await deliverSponsorMail(mail({ kind: row.kind, locale: row.locale }), d)).toEqual({
      state: 'sent',
    });
    const [, input] = vi.mocked(d.sendMail).mock.calls[0] ?? [];
    const links = Object.entries(input ?? {}).flatMap(([name, value]) =>
      name.endsWith('Url') ? [String(value)] : []
    );
    const token = optOutToken(d.secret, 'e1');
    const expected = row.pages.map(
      page => `https://tenant.example/${row.locale}/${page.replace('TOKEN', token)}`
    );
    links.sort((a, b) => a.localeCompare(b));
    expect(links).toEqual(expected);
  });

  it('uses only the auth activation helper and finishes after one success', async () => {
    const d = deps();
    expect(await deliverSponsorMail(mail({ kind: 'activation' }), d)).toEqual({ state: 'sent' });
    expect(d.sendActivation).toHaveBeenCalledWith('current@example.test');
    expect(d.sendMail).not.toHaveBeenCalled();
    expect(() => sponsorMailInput(mail({ kind: 'activation' }), d)).toThrow(
      'activation_requires_auth_helper'
    );
  });

  it('never sends rejected or erased work, and discards provider error text', async () => {
    const d = deps();
    expect(
      await deliverSponsorMail(mail({ check: { send: false, reason: 'before_start' } }), d)
    ).toEqual({ state: 'skipped', reason: 'before_start' });
    expect(await deliverSponsorMail(mail({ recipient: null }), d)).toEqual({
      state: 'skipped',
      reason: 'recipient_missing',
    });
    expect(d.sendMail).not.toHaveBeenCalled();
    d.sendMail = vi.fn(async () => ({ ok: false, code: 'private@example.test token=secret' }));
    expect(await deliverSponsorMail(mail(), d)).toEqual({ state: 'error', code: 'send_failed' });
    d.sendMail = vi.fn(async () => {
      throw new Error('private@example.test');
    });
    expect(await deliverSponsorMail(mail(), d)).toEqual({ state: 'error', code: 'send_exception' });
  });

  it.each([
    ['intent', 'mk', 'mk'],
    // No stored language: the language of tenant-1, not the fixed one of the fake adapter.
    ['entry', null, 'sq'],
    ['missing_user', null, null],
  ])(
    'resolves %s targets, commits before send and processes sequentially',
    async (target, storedLocale, locale) => {
      const isIntent = target === 'intent';
      const exists = target !== 'missing_user';
      const localeRows = storedLocale ? [{ locale: storedLocale }] : [];
      const row = {
        id: 'm1',
        kind: isIntent ? 'membership_end_offer' : 'opt_out_confirmation',
        rosterEntryId: isIntent ? null : 'e1',
        handoverIntentId: isIntent ? 'i1' : null,
        userId: isIntent ? 'u1' : null,
        attempts: 1,
      };
      const entryTarget = {
        entry: { id: 'e1', userId: 'u1', emailNormalized: 'stale@example.test' },
        effectiveEnd: now.toISOString(),
        termEnd: now.toISOString(),
      };
      fake.rows.push(
        [{ id: 'm1' }, { id: 'm2' }],
        [row],
        ...(!isIntent ? [[entryTarget]] : []),
        exists ? [{ email: 'current@example.test' }] : [],
        ...(exists ? [[]] : []),
        ...(isIntent ? [[{ id: 'i1' }]] : []),
        ...(exists ? [localeRows] : []),
        [row],
        []
      );
      const d = deps();
      d.sendMail = vi.fn(async () => {
        expect(fake.inTransaction).toBe(false);
        expect(fake.writes).toHaveLength(1);
        return { ok: true };
      });
      expect(await runSponsorMailOutbox(getAuthority(), d, { now, limit: 2 })).toEqual({
        claimed: 2,
        outcomes: { [exists ? 'sent' : 'skipped']: 1, lease_lost: 1 },
      });
      expect(d.sendMail).toHaveBeenCalledTimes(exists ? 1 : 0);
      if (exists)
        expect(d.sendMail).toHaveBeenCalledWith(
          'current@example.test',
          expect.objectContaining({ kind: row.kind, locale }),
          expect.any(Function)
        );
      expect(
        sqlQueries().some(query => query.params.includes('u1') && query.params.includes('tenant-1'))
      ).toBe(true);
    }
  );
});

it("writes to an address without an account in the tenant's language", async () => {
  const row = { id: 'm1', kind: 'opt_out_confirmation', rosterEntryId: 'e1', attempts: 1 };
  const entryTarget = {
    entry: { id: 'e1', userId: null, emailNormalized: 'invited@example.test' },
    effectiveEnd: now.toISOString(),
    termEnd: now.toISOString(),
  };
  // Claim, row, entry, provisioning facts (none), then the completion read.
  fake.rows.push([{ id: 'm1' }], [row], [entryTarget], [], [row]);
  // Neither the fixed language of the fake adapter nor the default of tenant-1.
  const d = { ...deps(), locale: 'mk' as const };
  expect(await runSponsorMailOutbox(getAuthority(), d, { now, limit: 1 })).toEqual({
    claimed: 1,
    outcomes: { sent: 1 },
  });
  expect(d.sendMail).toHaveBeenCalledExactlyOnceWith(
    'invited@example.test',
    expect.objectContaining({ locale: 'mk' }),
    expect.any(Function)
  );
});

it('skips a revoked renewal without reading a language, even when that read would fail', async () => {
  const row = { id: 'm1', kind: 'renewal_notice', rosterEntryId: 'e1', attempts: 1 };
  const entryTarget = {
    entry: { id: 'e1', userId: 'u1', revokedAt: now.toISOString() },
    effectiveEnd: now.toISOString(),
    termEnd: now.toISOString(),
  };
  // Claim, row, entry, account, coverage, then the completion read.
  fake.rows.push(
    [{ id: 'm1' }],
    [row],
    [entryTarget],
    [{ email: 'current@example.test' }],
    [],
    [row]
  );
  const languageRead = vi.fn();
  fake.answerSelect = columns => {
    if (columns && 'locale' in columns) {
      languageRead();
      throw new Error('language_unavailable');
    }
    return undefined;
  };
  const d = deps();
  expect(await runSponsorMailOutbox(getAuthority(), d, { now, limit: 1 })).toEqual({
    claimed: 1,
    outcomes: { skipped: 1 },
  });
  expect(fake.writes).toContainEqual(
    expect.objectContaining({ state: 'skipped', lastErrorCode: 'entry_revoked' })
  );
  expect(languageRead).not.toHaveBeenCalled();
  expect(d.reportError).not.toHaveBeenCalled();
  expect(d.sendMail).not.toHaveBeenCalled();
});

it.each(['sponsor_notice', 'activation'] as const)(
  'settles %s suppression without retry or failure audit',
  async kind => {
    const dependencies = deps();
    dependencies.sendMail = vi.fn().mockResolvedValue({ ok: false, code: 'email_suppressed' });
    dependencies.sendActivation = vi
      .fn()
      .mockResolvedValue({ ok: false, code: 'email_suppressed' });
    const outcome = await deliverSponsorMail(mail({ kind }), dependencies);
    expect(outcome).toEqual({ state: 'skipped', reason: 'email_suppressed' });
    if (outcome === 'lease_lost') throw new Error('Unexpected lease loss');
    fake.rows = [[{ id: 'm1', attempts: 1, kind }]];
    expect(await finishMail(getAuthority(), lease, outcome, now)).toBe('skipped');
    expect(fake.writes).toContainEqual(
      expect.objectContaining({ state: 'skipped', leaseUntil: null, terminalAt: now.toISOString() })
    );
    // The transaction fake has no insert method: attempting a failure audit fails this test.
  }
);
