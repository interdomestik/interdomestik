import 'server-only';

import { APIError } from 'better-auth/api';
import { recordValue } from './authority-fields';
import { codeLoginEnabled } from './code-login-admission';

const GUARDED = {
  sendVerificationOTP: 'body',
  checkVerificationOTP: 'body',
  createVerificationOTP: 'body',
  getVerificationOTP: 'query',
  signInEmailOTP: 'body',
} as const;

type GuardedMethod = keyof typeof GUARDED;
type Endpoint = {
  (input: unknown): Promise<unknown>;
  options?: Partial<
    Record<'body' | 'query', { safeParse(input: unknown): { success: boolean; data?: unknown } }>
  >;
};

export function invalidCodeLogin(): APIError {
  return new APIError('BAD_REQUEST', { code: 'INVALID_OTP', message: 'Invalid OTP' });
}

function isGuardedMethod(name: PropertyKey): name is GuardedMethod {
  return typeof name === 'string' && Object.hasOwn(GUARDED, name);
}

function closedDelegateInput(
  method: GuardedMethod,
  endpoint: Endpoint,
  input: Record<string, unknown> | null
): Record<string, unknown> | undefined {
  if (method === 'signInEmailOTP') return;
  const field = GUARDED[method];
  const value = input?.[field];
  const parsed = endpoint.options?.[field]?.safeParse(value);
  const type = recordValue(parsed?.data)?.type;
  if (
    parsed?.success &&
    (type === 'email-verification' || type === 'forget-password' || type === 'change-email')
  ) {
    return { ...input, [field]: parsed.data };
  }
}

function closedReply(method: GuardedMethod, input: Record<string, unknown> | null): unknown {
  const wantResponse = input?.asResponse ?? input?.request instanceof Request;
  const response =
    method === 'sendVerificationOTP'
      ? { success: true }
      : method === 'getVerificationOTP'
        ? { otp: null }
        : null;
  if (!response) {
    const error = invalidCodeLogin();
    if (wantResponse) return Response.json(error.body, { status: error.statusCode });
    throw error;
  }
  if (wantResponse) return Response.json(response);
  if (input?.returnHeaders || input?.returnStatus) {
    return {
      response,
      ...(input.returnHeaders ? { headers: new Headers() } : {}),
      ...(input.returnStatus ? { status: 200 } : {}),
    };
  }
  return response;
}

// Keep Better Auth's original endpoint types, metadata and unguarded methods.
export function withCodeLoginApi<Api extends object>(raw: Api): Api {
  const wrapped = new Map<GuardedMethod, Endpoint>();
  return new Proxy(raw, {
    get(target, name, receiver) {
      const endpoint = Reflect.get(target, name, receiver) as unknown;
      if (!isGuardedMethod(name) || typeof endpoint !== 'function') return endpoint;
      const existing = wrapped.get(name);
      if (existing) return existing;
      const method = new Proxy(endpoint as Endpoint, {
        async apply(targetMethod, thisArg, args) {
          if (codeLoginEnabled()) return Reflect.apply(targetMethod, thisArg, args) as unknown;
          const input = recordValue(args[0]);
          const sanitized = closedDelegateInput(name, targetMethod, input);
          return sanitized
            ? (Reflect.apply(targetMethod, thisArg, [sanitized]) as unknown)
            : closedReply(name, input);
        },
      });
      wrapped.set(name, method);
      return method;
    },
  });
}
