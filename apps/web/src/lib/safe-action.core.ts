import {
  authorizeReadOnlySessionTenant,
  authorizeSessionTenant,
  type AuthorizedSession,
} from '@/lib/tenant-authority.server';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import * as Sentry from '@sentry/nextjs';
import { headers as nextHeaders } from 'next/headers';
import type { z } from 'zod';

import { assertSessionContext, checkBasis } from './safe-action.basis';
import { ACCESSOR, isOwnReadable, ownValue } from './safe-action.check-def';
import { classifyThrown } from './safe-action.classify';
import {
  actionFailure,
  FAILURE_CODES,
  toActionError,
  type ActionFailure,
} from './safe-action.failure';
import type { InputGuard } from './safe-action.guard';
import {
  assertPristineObjectPrototype,
  checkControlFlow,
  internalDefect,
} from './safe-action.recheck';
import { extractSubject, recordRefusal, type RefusalActor } from './safe-action.refusal';
import {
  isCountedSubjectType,
  isRefusalCode,
  type ActionBasis,
  type ActionError,
  type ActionSubject,
  type ActionSuccess,
  type ProtectedActionContext,
  type RecordedSubject,
} from './safe-action.types';

type Authenticated =
  | { kind: 'ok'; ctx: ProtectedActionContext; actor: RefusalActor }
  | { kind: 'refused'; failure: ActionFailure; actor: RefusalActor | null };

const SCOPE_CODES = new Set(['FORBIDDEN_NO_BRANCH', 'FORBIDDEN_NO_AGENT']);

function readSession(headers: Headers, readOnly: boolean): Promise<AuthorizedSession | null> {
  return readOnly ? authorizeReadOnlySessionTenant(headers) : authorizeSessionTenant(headers);
}

/**
 * Authentication and the session invariants, shared by both wrappers (design §1.1). An action that
 * declares `readOnlySession` never renews the session it reads; every other one still does.
 */
export async function authenticate(readOnlySession = false): Promise<Authenticated> {
  const requestHeaders = await nextHeaders();
  assertPristineObjectPrototype();
  let authorized: AuthorizedSession | null;
  try {
    authorized = await readSession(requestHeaders, readOnlySession);
    assertPristineObjectPrototype();
  } catch (error) {
    if (!checkControlFlow(error)) throw error;
    const thrown = (error ?? {}) as { name?: unknown; code?: unknown };
    if (thrown.name !== 'MissingTenantError' || thrown.code !== 'MISSING_TENANT') throw error;
    return { kind: 'refused', failure: actionFailure('MISSING_TENANT'), actor: null };
  }
  if (!authorized) return { kind: 'refused', failure: actionFailure('UNAUTHORIZED'), actor: null };
  const { session, authority } = authorized;
  const tenantId = readTenantAuthority(authority).tenantId;
  Sentry.setUser({ id: session.user.id, email: session.user.email, username: session.user.name });
  Sentry.setTag('tenantId', tenantId);
  if (session.user.role) Sentry.setTag('userRole', session.user.role);
  if (session.user.branchId) Sentry.setTag('branchId', session.user.branchId);
  const actor: RefusalActor = {
    authority,
    actorId: session.user.id,
    actorRole: session.user.role ?? null,
  };
  try {
    const scope = assertSessionContext(session);
    const ctx = {
      session,
      authority,
      tenantId,
      requestHeaders,
      userRole: session.user.role,
      scope,
    };
    assertPristineObjectPrototype();
    return { kind: 'ok', ctx, actor };
  } catch (error) {
    if (!checkControlFlow(error)) throw error;
    const code = ownValue(error, 'code');
    if (typeof code !== 'string' || !SCOPE_CODES.has(code)) throw error;
    const message = ownValue(error, 'message');
    return {
      kind: 'refused',
      failure: actionFailure(code, typeof message === 'string' ? message : undefined),
      actor,
    };
  }
}

export type Operation = {
  name: string;
  basis: ActionBasis | { kind: 'legacy' | 'officeOrSelf' };
  mandatoryRefusal?: boolean;
  subject: ActionSubject | null;
  form: boolean;
};
// Read the private brand from a canonical failure so accessors and inherited brands can be rejected.
const failureBrand = Object.getOwnPropertySymbols(actionFailure('INTERNAL_SERVER_ERROR'))[0];

function failureState(outcome: unknown): 'data' | 'failure' | 'defect' {
  if (!outcome || typeof outcome !== 'object') return 'data';
  for (let value: object | null = outcome; value !== null; value = Object.getPrototypeOf(value)) {
    if (!isOwnReadable(value)) return 'defect';
    if (Object.hasOwn(value, failureBrand)) {
      return value === outcome && ownValue(value, failureBrand) === true ? 'failure' : 'defect';
    }
  }
  return 'data';
}

// "Not found" on a case or a document is also the answer for one that is not the caller's, so it is
// recorded like a refusal (trigger (a) of DIRECTION 6.4). The caller's answer does not change.
function isUnseenCase({ subject }: Operation, code: string): boolean {
  return code === 'NOT_FOUND' && isCountedSubjectType(subject?.type);
}

function refusalForAudit(
  op: Operation,
  raw: unknown,
  outcome: unknown,
  code: string,
  actor: RefusalActor | null,
  snapshotted: boolean
) {
  const reason = ownValue(outcome, 'reason');
  const refusalCode = isRefusalCode(code) ? code : FAILURE_CODES.find(key => key === code);
  if (!op.mandatoryRefusal && !isRefusalCode(code) && !isUnseenCase(op, code)) return null;
  const subject =
    actor && op.subject
      ? extractSubject(op.subject, raw, { form: op.form, actorId: actor.actorId, snapshotted })
      : ({ type: op.subject?.type ?? 'unknown' } as RecordedSubject);
  assertPristineObjectPrototype();
  return {
    __proto__: null,
    operation: op.name,
    basis: op.basis.kind,
    code: refusalCode ?? 'INTERNAL_SERVER_ERROR',
    subject,
    ...(reason === 'cross_tenant' ? ({ reason } as const) : {}),
  } as const;
}

function copyFailure(outcome: unknown, code: string, error: string): ActionFailure {
  const options: ActionFailure = Object.assign(Object.create(null), {
    code,
    error,
    [failureBrand]: true,
  });
  for (const key of ['conceal', 'issues', 'retryAfter'] as const) {
    const value = ownValue(outcome, key);
    if (value !== undefined && value !== ACCESSOR) Object.assign(options, { [key]: value });
  }
  return options;
}

export async function finalize<T>(
  op: Operation,
  raw: unknown,
  outcome: T | ActionFailure,
  actor: RefusalActor | null,
  snapshotted = false
): Promise<ActionSuccess<T> | ActionError> {
  assertPristineObjectPrototype();
  const state = failureState(outcome);
  if (state === 'data') {
    const result: ActionSuccess<T> =
      outcome === undefined ? { success: true } : { success: true, data: outcome as T };
    assertPristineObjectPrototype();
    return result;
  }
  const code = ownValue(outcome, 'code');
  const error = ownValue(outcome, 'error');
  if (state === 'defect' || typeof code !== 'string' || typeof error !== 'string') {
    const result = toActionError(internalDefect(op.name, 'invalid_failure'));
    assertPristineObjectPrototype();
    return result;
  }
  const refusal = refusalForAudit(op, raw, outcome, code, actor, snapshotted);
  if (refusal) {
    const audit = await recordRefusal(refusal, actor, op.mandatoryRefusal);
    assertPristineObjectPrototype();
    if (op.mandatoryRefusal && !audit.ok)
      return toActionError(actionFailure('SERVICE_UNAVAILABLE'));
  }
  const result = toActionError(copyFailure(outcome, code, error));
  assertPristineObjectPrototype();
  return result;
}

export function failureOfThrown(error: unknown, operation: string): ActionFailure {
  if (!checkControlFlow(error)) return internalDefect(operation, 'uninspectable_error');
  const classified = classifyThrown(error, operation);
  if (classified.kind === 'internal') return actionFailure('INTERNAL_SERVER_ERROR');
  return actionFailure(classified.code, classified.error, {
    ...(classified.reason ? { reason: classified.reason } : {}),
  });
}

export type ProtectedDefinition<S extends z.ZodType, T> = {
  name: string;
  basis: Exclude<ActionBasis, { kind: 'public' }>;
  guard: InputGuard;
  subject: ActionSubject;
  readOnlySession: boolean;
  handler: (input: z.output<S>, ctx: ProtectedActionContext) => Promise<T | ActionFailure>;
};

export async function runProtected<S extends z.ZodType, T>(
  def: ProtectedDefinition<S, T>,
  raw: unknown,
  form: boolean
): Promise<ActionSuccess<T> | ActionError> {
  assertPristineObjectPrototype();
  const op: Operation = { name: def.name, basis: def.basis, subject: def.subject, form };
  let actor: RefusalActor | null = null;
  let outcome: T | ActionFailure;
  let snapshotted = false;
  try {
    const auth = await authenticate(def.readOnlySession);
    assertPristineObjectPrototype();
    actor = auth.actor;
    const failure =
      auth.kind === 'refused' ? auth.failure : checkBasis(def.basis, auth.ctx.session);
    if (auth.kind === 'refused') {
      outcome = auth.failure;
    } else if (failure) {
      outcome = failure;
    } else {
      const guarded = await def.guard.run(raw, form);
      assertPristineObjectPrototype();
      if (guarded.snapshot !== null) {
        raw = guarded.snapshot;
        snapshotted = true;
      }
      switch (guarded.kind) {
        case 'invalid':
          outcome = guarded.failure;
          break;
        case 'thrown':
          throw guarded.error;
        case 'defect':
          outcome = internalDefect(def.name, guarded.reason ?? 'parsed_shape');
          break;
        case 'value':
          assertPristineObjectPrototype();
          outcome = await def.handler(guarded.value as z.output<S>, auth.ctx);
          assertPristineObjectPrototype();
      }
    }
  } catch (error) {
    outcome = failureOfThrown(error, def.name);
  }
  const result = await finalize<T>(op, raw, outcome, actor, snapshotted);
  assertPristineObjectPrototype();
  return result;
}
