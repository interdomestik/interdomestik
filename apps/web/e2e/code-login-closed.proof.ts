import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { api, json } from './gate/s5-otp-mailbox.fixture';
import { routes } from './routes';
import { withAnonymousPage } from './utils/anonymous-context';
import { gotoApp } from './utils/navigation';

const sendPath = '/api/auth/email-otp/send-verification-otp';
const verifyPath = '/api/auth/sign-in/email-otp';

function neutralOrigin() {
  const host = process.env.IDA_HOST ?? 'ida.127.0.0.1.nip.io:3000';
  return new URL(host.includes('://') ? host : `http://${host}`).origin;
}

async function messageCount(email: string) {
  const query = encodeURIComponent(`to:"${email}"`);
  const result = await json<{ messages: unknown[] }>(await fetch(api(`search?query=${query}`)));
  return result.messages.length;
}

test('closed code login has no sign-in mail or session in a fresh browser', async ({
  browser,
}, info) => {
  const email = `closed-code-login-${randomUUID()}@example.invalid`;
  const origin = neutralOrigin();
  await withAnonymousPage(browser, info, async page => {
    await gotoApp(page, routes.home('sq'), info, {
      baseURL: origin,
      marker: 'free-start-intake-shell',
    });
    expect(await messageCount(email)).toBe(0);

    const result = await page.evaluate(
      async ({ email, sendPath, verifyPath }) => {
        const submit = async (path: string, body: object) => {
          const response = await fetch(path, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email, ...body }),
          });
          return { status: response.status, body: (await response.json()) as unknown };
        };
        return {
          send: await submit(sendPath, { type: 'sign-in', identityCodeLogin: 'open' }),
          verify: await submit(verifyPath, {
            otp: '000001',
            onboarding: { tenant: 'tenant_ks', mode: 'deferred' },
            identityCodeLogin: 'open',
          }),
        };
      },
      { email, sendPath, verifyPath }
    );

    expect(result.send).toEqual({ status: 200, body: { success: true } });
    expect(result.verify).toEqual({
      status: 400,
      body: { code: 'INVALID_OTP', message: 'Invalid OTP' },
    });
    expect(
      (await page.context().cookies()).filter(cookie =>
        /better-auth\.(?:session|dont_remember)/u.test(cookie.name)
      )
    ).toEqual([]);
    expect(await messageCount(email)).toBe(0);
  });
});
