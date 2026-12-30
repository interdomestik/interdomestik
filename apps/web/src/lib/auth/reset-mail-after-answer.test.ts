import { getTestInstance } from 'better-auth/test';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The real Better Auth handler with our reset callback and our mail module; only the platform's
// `after`, the mailbox check and the mail transport are replaced.
const mocks = vi.hoisted(() => ({
  register: vi.fn<(callback: () => Promise<void>) => void>(),
  deferred: [] as Array<() => Promise<void>>,
  release: vi.fn(),
  send: vi.fn(),
  deliver:
    vi.fn<typeof import('@interdomestik/domain-communications/auth-delivery').deliverAuthMail>(),
  render: vi.fn(),
}));

vi.mock('next/server', () => ({
  after: mocks.register,
}));
vi.mock('./different-email-recovery-store', () => ({ releaseResetMailIfCurrent: mocks.release }));
vi.mock('@interdomestik/domain-communications/email', () => ({
  sendPasswordResetEmail: mocks.send,
}));
vi.mock('@interdomestik/domain-communications/auth-delivery', () => ({
  deliverAuthMail: mocks.deliver,
  renderPasswordResetEmail: mocks.render,
}));

import { authProviders } from './providers';
import { withResetMailAfterAnswer } from './reset-mail-timing';

const ORIGIN = 'http://ida.localhost:3000';
const KNOWN = 'member@example.test';
const neutralReply = {
  status: 200,
  body: {
    status: true,
    message: 'If this email exists in our system, check your email for the reset link',
  },
};

async function requestReset(email: string) {
  const { auth } = await getTestInstance(
    {
      baseURL: ORIGIN,
      emailAndPassword: authProviders.emailAndPassword,
      user: { additionalFields: { tenantId: { type: 'string', input: false } } },
    },
    { disableTestUser: true }
  );
  const context = await auth.$context;
  await context.adapter.create({
    model: 'user',
    data: { email: KNOWN, name: 'Member', emailVerified: true, tenantId: 'tenant_mk' },
    forceAllowId: false,
  });
  const request = new Request(`${ORIGIN}/api/auth/request-password-reset`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ email, redirectTo: '/sq/reset-password' }),
  });
  const answer = withResetMailAfterAnswer(() => auth.handler(request));
  const waited = new Promise<'still waiting'>(resolve =>
    setTimeout(resolve, 2_000, 'still waiting')
  );
  const response = await Promise.race([answer, waited]);
  if (response === 'still waiting') throw new Error('The answer waits for the mail');
  return { status: response.status, body: await response.json() };
}

describe('reset mail after the answer', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.deferred.length = 0;
    mocks.register.mockImplementation(callback => {
      mocks.deferred.push(callback);
    });
    mocks.release.mockResolvedValue(true);
    mocks.send.mockResolvedValue({ success: true, id: 'mail' });
    mocks.deliver.mockImplementation(async mail => {
      mail.render('sq');
      const result = await mocks.send(mail.email, mocks.render.mock.calls.at(-1)?.[0].resetUrl);
      if (!result.success && !result.suppressed) throw new Error('DeliveryRefused');
      return result.success ? 'sent' : 'suppressed';
    });
  });

  it('answers a known address before the send has finished, like an unknown one', async () => {
    let finish = () => {};
    mocks.send.mockReturnValue(
      new Promise(resolve => {
        finish = () => resolve({ success: true, id: 'mail' });
      })
    );
    const known = await requestReset(KNOWN);
    expect(known.status).toBe(200);
    expect(known).toEqual(neutralReply);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.deferred).toHaveLength(1);

    const sending = mocks.deferred[0]();
    await vi.waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    expect(mocks.send).toHaveBeenCalledWith(
      KNOWN,
      expect.stringContaining('/api/auth/reset-password/')
    );
    const mailedUrl: unknown = mocks.send.mock.calls[0]?.[1];
    if (typeof mailedUrl !== 'string') throw new Error('Reset mail did not contain a link');
    const link = new URL(mailedUrl);
    expect(link.origin).toBe(ORIGIN);
    expect(link.searchParams.get('callbackURL')).toBe('/sq/reset-password');
    finish();
    await sending;

    expect(await requestReset('nobody@example.test')).toEqual(known);
    expect(mocks.deferred).toHaveLength(1);
  });

  it('uses the admitted MK preference in the mailed copy while the SQ reply stays neutral', async () => {
    let continueDelivery = () => {};
    const held = new Promise<void>(resolve => {
      continueDelivery = resolve;
    });
    mocks.deliver.mockImplementationOnce(async mail => {
      await held;
      mail.render('mk');
      return 'sent';
    });
    expect(await requestReset(KNOWN)).toEqual(neutralReply);
    expect(mocks.deliver).not.toHaveBeenCalled();
    const delivery = mocks.deferred[0]();
    try {
      await vi.waitFor(() => expect(mocks.deliver).toHaveBeenCalledOnce());
      expect(mocks.render).not.toHaveBeenCalled();
      expect(mocks.deliver.mock.calls[0]?.[0].scope).toMatchObject({
        tenantId: 'tenant_mk',
        subject: expect.any(String),
        kind: 'password_reset',
      });
    } finally {
      continueDelivery();
      await delivery;
    }
    const [{ resetUrl, locale }] = mocks.render.mock.calls[0];
    expect(locale).toBe('mk');
    expect(new URL(resetUrl).origin).toBe(ORIGIN);
    expect(new URL(resetUrl).searchParams.get('callbackURL')).toBe('/mk/reset-password');
  });

  it('waits for the exact-mailbox release before registering delivery and answering', async () => {
    let release = (_current: boolean) => {};
    let entered = () => {};
    const atRelease = new Promise<void>(resolve => {
      entered = resolve;
    });
    mocks.release.mockImplementationOnce(
      () =>
        new Promise<boolean>(resolve => {
          release = resolve;
          entered();
        })
    );
    let answered = false;
    const reply = requestReset(KNOWN).then(value => {
      answered = true;
      return value;
    });
    try {
      await Promise.race([reply, atRelease]);
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(mocks.release).toHaveBeenCalledWith(expect.any(String), expect.any(String), KNOWN);
      expect(answered).toBe(false);
      expect(mocks.register).not.toHaveBeenCalled();
      expect(mocks.send).not.toHaveBeenCalled();
    } finally {
      release(true);
      await reply;
    }
    expect(await reply).toEqual(neutralReply);
    expect(mocks.deferred).toHaveLength(1);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it.each(['registration refused', 'task dropped'])(
    'keeps the neutral reply and never sends when the %s',
    async failure => {
      mocks.register.mockImplementationOnce(() => {
        if (failure === 'registration refused') throw new Error('Synthetic registration failure');
      });
      expect(await requestReset(KNOWN)).toEqual(neutralReply);
      expect(mocks.register).toHaveBeenCalledOnce();
      expect(mocks.deferred).toHaveLength(0);
      expect(mocks.send).not.toHaveBeenCalled();
    }
  );

  it('neither sends nor schedules a link for a mailbox the account no longer uses', async () => {
    mocks.release.mockResolvedValue(false);
    expect((await requestReset(KNOWN)).status).toBe(200);
    expect(mocks.release).toHaveBeenCalledOnce();
    expect(mocks.deferred).toHaveLength(0);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it.each([
    ['refused', () => Promise.resolve({ success: false, error: `SECRET ${KNOWN}` })],
    ['thrown', () => Promise.reject(new Error(`SECRET ${KNOWN}`))],
  ])('records a %s send without its content and still answers', async (_kind, outcome) => {
    const recorded = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.send.mockImplementation(outcome);
    expect((await requestReset(KNOWN)).status).toBe(200);
    await expect(mocks.deferred[0]?.()).resolves.toBeUndefined();

    expect(recorded).toHaveBeenCalledWith('Password reset mail not sent', expect.any(Error));
    const [, error] = recorded.mock.calls.at(-1) as [string, Error];
    expect(`${error.message} ${JSON.stringify(error.cause)}`).not.toMatch(/SECRET|@/);
    recorded.mockRestore();
  });

  it('does not record a suppressed address as a failure', async () => {
    const recorded = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.send.mockResolvedValue({ success: false, suppressed: true, error: 'email_suppressed' });
    await requestReset(KNOWN);
    await mocks.deferred[0]?.();
    expect(recorded).not.toHaveBeenCalled();
    recorded.mockRestore();
  });
});
