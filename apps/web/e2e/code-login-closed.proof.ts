import { expect, test } from '@playwright/test';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { withDisposableClient } from '../../../packages/database/src/disposable-client';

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

async function expectNoDeferredMail(email: string) {
  const deadline = performance.now() + 5_000;
  do {
    expect(await messageCount(email), 'disposable mailbox received sign-in mail').toBe(0);
    await delay(500);
  } while (performance.now() < deadline);
  expect(await messageCount(email)).toBe(0);
}

test('closed code login preserves a usable challenge and issues no mail or session', async ({
  browser,
}, info) => {
  const database = process.env.E2E_DATABASE_URL;
  if (!database || process.env.INTERDOMESTIK_CODE_LOGIN_DISPOSABLE_ONLY !== '1') {
    throw new Error('Code-login browser proof requires its isolated database.');
  }
  const id = randomUUID();
  const email = `closed-code-login-${id}@example.invalid`;
  const otp = String(randomInt(1_000_000)).padStart(6, '0');
  const identifier = `sign-in-otp-${email}`;
  // Match the pinned provider's hashed challenge format for this otherwise eligible account.
  const value = `${createHash('sha256').update(otp).digest('base64url')}:0`;
  await withDisposableClient(
    database,
    { applicationName: 'code-login-closed-proof' },
    async sql => {
      const snapshot = async () => ({
        users: await sql`select md5(row_to_json(u)::text) as fingerprint from "user" u
        where id = ${id} and tenant_id = 'tenant_ks' and "emailVerified" = true
          and tenant_classification_pending = true`,
        challenges: await sql`select md5(row_to_json(v)::text) as fingerprint from "verification" v
        where identifier = ${identifier} order by id`,
        sessions: await sql`select md5(row_to_json(s)::text) as fingerprint from "session" s
        where "userId" = ${id} order by id`,
      });
      await sql.begin(async tx => {
        await tx`insert into "user"
        ("id", "tenant_id", "name", "email", "emailVerified", "role",
         "tenant_classification_pending", "createdAt", "updatedAt")
        values (${id}, 'tenant_ks', 'Disposable proof', ${email}, true, 'member', true, now(), now())`;
        await tx`insert into "verification"
        (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
        values (${randomUUID()}, ${identifier}, ${value}, now() + interval '5 minutes', now(), now())`;
      });
      const before = await snapshot();
      expect(before.users).toHaveLength(1);
      expect(before.challenges).toHaveLength(1);
      expect(before.sessions).toHaveLength(0);
      await withAnonymousPage(browser, info, async page => {
        await gotoApp(page, routes.home('sq'), info, {
          baseURL: neutralOrigin(),
          marker: 'free-start-intake-shell',
        });
        expect(await messageCount(email)).toBe(0);

        const result = await page.evaluate(
          async ({ email, otp, sendPath, verifyPath }) => {
            const submit = async (route: string, body: object) => {
              const response = await fetch(route, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ email, ...body }),
              });
              const payload: unknown = await response.json();
              if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
                return { status: response.status, keysMatch: false, valuesMatch: false };
              }
              const record = payload as Record<string, unknown>;
              const expected: Record<string, unknown> =
                route === verifyPath
                  ? { code: 'INVALID_OTP', message: 'Invalid OTP' }
                  : { success: true };
              const keysMatch =
                Object.keys(record).length === Object.keys(expected).length &&
                Object.keys(expected).every(key => Object.hasOwn(record, key));
              const valuesMatch =
                keysMatch &&
                Object.entries(expected).every(([key, value]) => record[key] === value);
              return { status: response.status, keysMatch, valuesMatch };
            };
            // Trying the correct code first prevents an accidentally open send from rotating it.
            const verify = await submit(verifyPath, {
              otp,
              onboarding: { tenant: 'tenant_ks', mode: 'deferred' },
              identityCodeLogin: 'open',
            });
            const send = await submit(sendPath, { type: 'sign-in', identityCodeLogin: 'open' });
            return { send, verify };
          },
          { email, otp, sendPath, verifyPath }
        );

        expect(result.send).toEqual({ status: 200, keysMatch: true, valuesMatch: true });
        expect(result.verify).toEqual({ status: 400, keysMatch: true, valuesMatch: true });
        expect(
          (await page.context().cookies()).some(cookie =>
            /better-auth\.(?:session|dont_remember)/u.test(cookie.name)
          )
        ).toBe(false);
        await expectNoDeferredMail(email);
        expect(await snapshot()).toEqual(before);
      });
    }
  );
});
