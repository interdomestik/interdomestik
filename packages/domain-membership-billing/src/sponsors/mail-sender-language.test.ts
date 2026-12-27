import { renderSponsorMail } from '@interdomestik/domain-communications/sponsor-mail';
import { describe, expect, it, vi } from 'vitest';
import { deps, fake, getAuthority, mail, now } from './mail-sender.test-support';
import { deliverSponsorMail, runSponsorMailOutbox } from './mail-sender';
import { optOutToken } from './roster-crypto';

describe('language of the company mails', () => {
  it("writes texts, dates and links in the recipient's language, not the tenant's", async () => {
    const d = deps();
    d.formatDate = (date, locale) => `${locale} ${date.getUTCFullYear()}`;
    expect(await deliverSponsorMail(mail({ locale: 'mk' }), d)).toEqual({ state: 'sent' });
    expect(d.sendMail).toHaveBeenCalledExactlyOnceWith(
      'current@example.test',
      expect.objectContaining({
        locale: 'mk',
        startDate: 'mk 2027',
        // The last covered day of a cover that stops at the start of 1 January 2028.
        termEnd: 'mk 2027',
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
    const d = { ...deps(), locale: 'sq' as const };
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
    const rendered = renderSponsorMail(input);
    expect(rendered.html).toContain(`<html lang="${row.locale}">`);
    if (row.locale === 'mk') {
      expect(rendered.subject).toMatch(/\p{Script=Cyrillic}/u);
      expect(rendered.text.split('\n\n').slice(2).join('\n\n')).toMatch(/\p{Script=Cyrillic}/u);
    }
  });

  it('reads a separate preference for each recipient in one dispatch run', async () => {
    const targets = [
      { id: 'm1', locale: 'mk', email: 'mk@example.test' },
      { id: 'm2', locale: 'sq', email: 'sq@example.test' },
    ];
    fake.rows.push(targets.map(({ id }) => ({ id })));
    for (const { id, locale, email } of targets) {
      const row = { id, userId: id, kind: 'membership_end_offer', attempts: 1 };
      fake.rows.push([row], [{ email }], [], [{ locale }], [row]);
    }
    const d = { ...deps(), locale: 'sq' as const };
    expect(await runSponsorMailOutbox(getAuthority(), d, { now, limit: 2 })).toEqual({
      claimed: 2,
      outcomes: { sent: 2 },
    });
    const sent = vi.mocked(d.sendMail).mock.calls.map(([to, input]) => [to, input.locale]);
    expect(sent).toEqual(targets.map(({ email, locale }) => [email, locale]));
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
});
