import { uploadErrorResponse } from '@/app/api/claims/evidence-upload/upload-error-response';
import { LOCALES } from '@/i18n/locales';
import type { z } from 'zod';

import { isKey } from './safe-action.check-def';
import { defaultFailureMessage, toActionError, type FailureCode } from './safe-action.failure';
import { assertPristineObjectPrototype } from './safe-action.guard';
import { checkControlFlow, internalDefect } from './safe-action.recheck';
import type { ActionError, ActionSuccess } from './safe-action.types';
import type { WritingMethod } from './safe-route';

export const ROUTE_STATUS = Object.freeze({
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  FORBIDDEN_NO_BRANCH: 403,
  FORBIDDEN_NO_AGENT: 403,
  FORBIDDEN_SCOPE_MISMATCH: 403,
  MISSING_TENANT: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMITED: 429,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL_SERVER_ERROR: 500,
} satisfies Record<FailureCode, number>);

const CACHE_HEADERS = { 'Cache-Control': 'no-store' };
const REPLY_BRAND: unique symbol = Symbol('safe-route.reply');
type JsonValue = z.output<ReturnType<typeof z.json>>;
export type RouteReply = { readonly [REPLY_BRAND]: true };
const replies = new WeakMap<RouteReply, { status: 200 | 201 | 204; body: JsonValue | undefined }>();

export function routeReply(status: 200 | 201, body?: JsonValue): RouteReply;
export function routeReply(status: 204): RouteReply;
export function routeReply(status: 200 | 201 | 204, body?: JsonValue): RouteReply {
  assertPristineObjectPrototype();
  if (
    (status !== 200 && status !== 201 && status !== 204) ||
    (status === 204 && body !== undefined)
  ) {
    throw new TypeError('routeReply requires status 200 or 201, or status 204 without a body');
  }
  const reply = Object.freeze({ [REPLY_BRAND]: true as const });
  replies.set(reply, { status, body });
  return reply;
}

export function methodNotAllowed(method: WritingMethod): Response {
  return new Response(null, { status: 405, headers: { ...CACHE_HEADERS, Allow: method } });
}

function failureResponse(result: ActionError, inputFailure: boolean): Response {
  const code = isKey(ROUTE_STATUS, result.code) ? result.code : 'INTERNAL_SERVER_ERROR';
  const headers = new Headers(CACHE_HEADERS);
  if (code === 'RATE_LIMITED' || code === 'SERVICE_UNAVAILABLE') {
    const seconds = result.retryAfter;
    headers.set(
      'Retry-After',
      String(seconds && Number.isSafeInteger(seconds) && seconds > 0 ? seconds : 1)
    );
  }
  const body: ActionError = { success: false, code, error: defaultFailureMessage(code) };
  if (code === 'VALIDATION_ERROR' && inputFailure && result.issues) body.issues = result.issues;
  return Response.json(body, { status: ROUTE_STATUS[code], headers });
}

function jsonSuccessResponse(name: string, body: unknown, status: number): Response {
  let json: string | undefined;
  try {
    json = JSON.stringify(body);
    if (json === undefined) throw new TypeError('Route response body is not JSON serializable');
  } catch (error) {
    checkControlFlow(error);
    const result = toActionError(internalDefect(name, 'unserializable_result'));
    assertPristineObjectPrototype();
    return failureResponse(result, false);
  }
  assertPristineObjectPrototype();
  return new Response(json, {
    status,
    headers: { ...CACHE_HEADERS, 'Content-Type': 'application/json' },
  });
}

export function routeResponse<T>(
  name: string,
  result: ActionSuccess<T> | ActionError,
  inputFailure = false,
  multipartLocale?: string
): Response {
  assertPristineObjectPrototype();
  if (!result.success && result.code === 'PAYLOAD_TOO_LARGE' && multipartLocale !== undefined) {
    const locale = LOCALES.find(value => value === multipartLocale.toLowerCase()) ?? 'en';
    const response = uploadErrorResponse(
      'evidence_too_large',
      ROUTE_STATUS.PAYLOAD_TOO_LARGE,
      locale
    );
    response.headers.set('Cache-Control', CACHE_HEADERS['Cache-Control']);
    return response;
  }
  if (!result.success) return failureResponse(result, inputFailure);
  const reply = replies.get(result.data as RouteReply);
  if (!reply) return jsonSuccessResponse(name, result, 200);
  const { status, body } = reply;
  return body === undefined
    ? new Response(null, { status, headers: CACHE_HEADERS })
    : jsonSuccessResponse(name, body, status);
}
