import { renderSponsorMail } from '@interdomestik/domain-communications/sponsor-mail';
import { describe, expect, it, vi } from 'vitest';
import { deps, fake, getAuthority, mail, now, seedMail } from './mail-sender.test-support';
import { runSponsorMailOutbox, sponsorMailInput } from './mail-sender';
import { inRecipientLanguage } from './mail-input';
import { optOutToken } from './roster-crypto';

describe('language of the company mails', () => {
  it("writes texts, dates and links in the recipient's language, not the tenant's", () => {
    const d = deps();
    d.formatDate = (date, locale) => `${locale} ${date.getUTCFullYear()}`;
    const fixture = mail({ locale: 'mk' });
    const input = sponsorMailInput(fixture, inRecipientLanguage(fixture, d));
    expect(input).toMatchObject({
      locale: 'mk',
      startDate: 'mk 2027',
      termEnd: 'mk 2027',
      loginUrl: 'https://tenant.example/mk/login',
    });
    expect(renderSponsorMail(input).html).toContain('<html lang="mk">');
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
  )("links the $kind mail to pages in the recipient's language: $locale", row => {
    const d = { ...deps(), locale: 'sq' as const };
    const fixture = mail({ kind: row.kind, locale: row.locale });
    const input = sponsorMailInput(fixture, inRecipientLanguage(fixture, d));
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
    seedMail({ second: true });
    const fallback = fake.answerSelect;
    let current = targets[0];
    fake.answerSelect = (columns, params) => {
      if (!columns && params.includes('claimed')) {
        current = targets.find(item => params.includes(item.id)) ?? current;
      }
      const claim = {
        id: current.id,
        kind: 'opt_out_confirmation',
        rosterEntryId: 'e1',
        attempts: 1,
      };
      if (!columns) return [claim];
      if (columns.admitted) return [{ row: claim, admitted: true }];
      if (columns.email) return [{ email: current.email }];
      if (columns.locale) return [{ locale: current.locale }];
      if (columns.effectiveEnd) {
        const [target] = (fallback?.(columns, params) ?? []) as [
          { entry: Record<string, unknown> },
        ];
        return [{ ...target, entry: { ...target.entry, userId: current.id } }];
      }
      return fallback?.(columns, params);
    };
    const d = { ...deps(), locale: 'sq' as const };
    expect(await runSponsorMailOutbox(getAuthority(), d, { now, limit: 2 })).toEqual({
      claimed: 2,
      outcomes: { sent: 2 },
    });
    expect(
      vi
        .mocked(d.sendMail)
        .mock.calls.map(([to, input]) => [to, /<html lang="(\w+)">/u.exec(input.html)?.[1]])
    ).toEqual(targets.map(({ email, locale }) => [email, locale]));
  });

  it("writes to an address without an account in the tenant's language", async () => {
    const localeRead = vi.fn((): never => {
      throw new Error('No account preference may be read');
    });
    seedMail({
      entry: { userId: null, emailHmac: 'synthetic', emailNormalized: 'invited@example.test' },
      localeError: localeRead,
    });
    const d = { ...deps(), locale: 'mk' as const };
    expect(await runSponsorMailOutbox(getAuthority(), d, { now, limit: 1 })).toEqual({
      claimed: 1,
      outcomes: { sent: 1 },
    });
    expect(d.sendMail).toHaveBeenCalledExactlyOnceWith(
      'invited@example.test',
      expect.objectContaining({ html: expect.stringContaining('<html lang="mk">') }),
      expect.objectContaining({ canSend: expect.any(Function) })
    );
    expect(localeRead).not.toHaveBeenCalled();
  });

  it('skips a revoked renewal without reading a language, even when that read would fail', async () => {
    const languageRead = vi.fn((): never => {
      throw new Error('language_unavailable');
    });
    seedMail({
      row: { kind: 'renewal_notice' },
      entry: { revokedAt: now.toISOString() },
      localeError: languageRead,
    });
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
  it('closes an eligible delivery when the language read fails', async () => {
    seedMail({
      localeError: () => {
        throw new Error('synthetic unavailable preference');
      },
    });
    const d = deps();
    expect(await runSponsorMailOutbox(getAuthority(), d, { now, limit: 1 })).toEqual({
      claimed: 1,
      outcomes: { skipped: 1 },
    });
    expect(fake.writes.at(-1)).toMatchObject({ lastErrorCode: 'locale_unavailable' });
    expect(d.reportError).toHaveBeenCalledExactlyOnceWith('locale_unavailable');
    expect(d.sendMail).not.toHaveBeenCalled();
  });
});
