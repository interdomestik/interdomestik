import type { BetterAuthPlugin, DBTransactionAdapter } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { AsyncLocalStorage } from 'node:async_hooks';
import { z } from 'zod';
import { recordValue } from './authority-fields';
import { mailboxSignInClosed, memberSignInClosed } from './member-sign-in-fence-reader';

// Keep the original request intact for Better Auth's parser and origin checks.
// Only this dispatch sees a missing user, even when a real foreign account exists.
const unavailableSignIn = new AsyncLocalStorage<true>();

export function withUnavailableSignIn(dispatch: () => Promise<Response>) {
  return unavailableSignIn.run(true, dispatch);
}

function fencedReads(storage: DBTransactionAdapter): DBTransactionAdapter {
  return {
    ...storage,
    async findOne<T>(query: Parameters<typeof storage.findOne>[0]) {
      if (query.model === 'user' && unavailableSignIn.getStore()) return null;
      const result = await storage.findOne<T>(query);
      if (!result) return result;
      const record = recordValue(result);
      if (query.model === 'account' && query.join?.user) {
        // A null linked account would let OAuth try another identity by email.
        if (await memberSignInClosed(record?.userId)) throw new Error('Identity unavailable');
        return result;
      }
      if (query.model !== 'user' && query.model !== 'session') return result;
      const id = query.model === 'user' ? record?.id : record?.userId;
      return (await memberSignInClosed(id)) ? null : result;
    },
    async findMany<T>(query: Parameters<typeof storage.findMany>[0]) {
      const result = await storage.findMany<T>(query);
      if (query.model !== 'account' || !query.join?.user) return result;
      // Better Auth 1.7 reads up to two owners. Filtering would hide duplicates or allow email fallback.
      const closed = await Promise.all(
        result.map(account => memberSignInClosed(recordValue(account)?.userId))
      );
      if (closed.some(value => value !== false)) throw new Error('Identity unavailable');
      return result;
    },
  };
}

const issue = new Set([
  '/email-otp/send-verification-otp',
  '/email-otp/request-password-reset',
  '/forget-password/email-otp',
]);
// Only these three handlers reject malformed email syntax before OTP work.
const validatesEmail = new Set([
  '/email-otp/send-verification-otp',
  '/email-otp/check-verification-otp',
  '/email-otp/verify-email',
]);
const redeem = new Set([
  '/sign-in/email-otp',
  '/email-otp/check-verification-otp',
  '/email-otp/verify-email',
  '/email-otp/reset-password',
]);

export function memberFencePlugin() {
  return {
    id: 'member-sign-in-fence',
    // Feed the library its normal missing-user result, including its dummy password work
    // and neutral reset response. Session reads must check the row even with a valid cookie,
    // so a session cookie cache or secondary storage is refused rather than left to defaults.
    // Better Auth rebuilds its internal adapter from the context adapter returned here.
    // The drizzle adapter has no database transactions (schema.ts), so provider
    // transactions run as-is on the fenced storage; member-sign-in-fence.test.mjs holds that.
    init(ctx) {
      if (ctx.options.session?.cookieCache?.enabled || ctx.options.secondaryStorage) {
        throw new Error('Member sign-in requires live session reads');
      }
      const fenced = fencedReads(ctx.adapter);
      return { context: { adapter: { ...fenced, transaction: callback => callback(fenced) } } };
    },
    hooks: {
      before: [
        {
          matcher: ctx => ctx.path !== undefined && (issue.has(ctx.path) || redeem.has(ctx.path)),
          handler: createAuthMiddleware(async ctx => {
            const email = ctx.body?.email;
            const plugin = ctx.context.getPlugin('email-otp');
            const endpoint = Object.values(plugin?.endpoints ?? {}).find(
              item => item.path === ctx.path
            );
            if (!endpoint || !('body' in endpoint.options)) throw new Error('Missing OTP endpoint');
            // Before hooks run before body validation. Let the provider reject
            // malformed requests itself, without reading or consuming a challenge.
            if (!endpoint.options.body.safeParse(ctx.body).success) return;
            if (ctx.path === '/email-otp/reset-password') {
              const { minPasswordLength, maxPasswordLength } = ctx.context.password.config;
              const length = ctx.body.password.length;
              if (length < minPasswordLength || length > maxPasswordLength) return;
            }
            if (validatesEmail.has(ctx.path) && !z.email().safeParse(email).success) return;
            if (!(await mailboxSignInClosed(email))) return;
            if (issue.has(ctx.path)) return ctx.json({ success: true });
            throw new APIError('BAD_REQUEST', { code: 'INVALID_OTP', message: 'Invalid OTP' });
          }),
        },
        {
          matcher: ctx => ctx.path === '/reset-password',
          handler: createAuthMiddleware(async ctx => {
            const token = ctx.body?.token || ctx.query?.token;
            if (typeof token !== 'string' || !token) return;
            const proof = await ctx.context.internalAdapter.findVerificationValue(
              `reset-password:${token}`
            );
            if (proof && (await memberSignInClosed(proof.value))) {
              throw new APIError('BAD_REQUEST', {
                code: 'INVALID_TOKEN',
                message: 'Invalid token',
              });
            }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
