import { and, eq, sql, user } from '@interdomestik/database';
import * as recipientLocale from '@interdomestik/domain-communications/recipient-locale';
import { expect, vi } from 'vitest';

import type { PaymentPortDatabase } from '../../../../database/test/exchange-rates.fixture';
import type { SponsorMailDeps } from '../mail-sender';

export async function proveLocaleFailure({
  fixture,
  deps,
  peer,
}: {
  fixture: {
    enqueue(): Promise<string>;
    run(): Promise<{ claimed: number; outcomes: Record<string, number> }>;
  };
  deps: SponsorMailDeps;
  peer: PaymentPortDatabase['peer'];
}) {
  const id = await fixture.enqueue();
  let statementError: unknown;
  let abortedError: unknown;
  const localeRead = vi
    .spyOn(recipientLocale, 'resolveRecipientLocale')
    .mockImplementationOnce(async (tx, tenantId, userId) => {
      const account = and(eq(user.tenantId, tenantId), eq(user.id, userId));
      try {
        await tx
          .select({ broken: sql`1 / 0` })
          .from(user)
          .where(account);
      } catch (error) {
        statementError = error;
        try {
          await tx.select({ id: user.id }).from(user).where(account);
        } catch (aborted) {
          abortedError = aborted;
        }
        throw error;
      }
      throw new Error('Expected PostgreSQL to abort the locale statement');
    });
  try {
    expect(await fixture.run()).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(localeRead).toHaveBeenCalledOnce();
    expect(statementError).toMatchObject({ cause: { code: '22012' } });
    expect(abortedError).toMatchObject({ cause: { code: '25P02' } });
    const [finished] =
      await peer`select state, lease_until, last_error_code from sponsor_mail_outbox where id = ${id}`;
    expect(finished).toEqual({
      state: 'skipped',
      lease_until: null,
      last_error_code: 'locale_unavailable',
    });
    expect(deps.reportError).toHaveBeenCalledExactlyOnceWith('locale_unavailable');
    expect(deps.sendActivation).not.toHaveBeenCalled();
    expect(deps.sendMail).not.toHaveBeenCalled();
  } finally {
    localeRead.mockRestore();
    vi.mocked(deps.reportError).mockClear();
  }
}
