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
import { isOwnReadable, ownValue } from './safe-action.check-def';
import { classifyThrown } from './safe-action.classify';
import {
  actionFailure,
  copyFailure,
  takeRefusalMark,
  refusalCodeFor,
  toActionError,
  type ActionFailure,
} from './safe-action.failure';
import type { InputGuard } from './safe-action.guard';
import {
  assertPristineObjectPrototype,
  checkControlFlow,
  internalDefect,
} from './safe-action.recheck';
import {
  extractSubject,
  recordRefusal,
  targetSubject,
  type RefusalActor,
} from './safe-action.refusal';
import {
  isCountedSubjectType,
  type ActionBasis,
  type ActionError,
  type ActionSubject,
  type ActionSuccess,
  type ProtectedActionContext,
  type RecordedSubject,
  type RefusalTarget,
} from './safe-action.types';

type Authenticated =
  | { kind: 'ok'; ctx: ProtectedActionContext; actor: RefusalActor }
  | { kind: 'refused'; failure: ActionFailure; actor: RefusalActor | null };

const SCOPE_CODES = new Set(['FORBIDDEN_NO_BRANCH', 'FORBIDDEN_NO_AGENT']);

/**
 * Authentication and the session invariants, shared by both wrappers (design §1.1). An action that
 * declares `readOnlySession` never renews the session it reads; every other one still does.
 */
export async function authenticate(
  sessionReader: typeof authorizeReadOnlySessionTenant = authorizeSessionTenant
): Promise<Authenticated> {
  const requestHeaders = await nextHeaders();
  assertPristineObjectPrototype();
  let authorized: AuthorizedSession | null;
  try {
    authorized = await sessionReader(requestHeaders);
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
  refusalTarget?: RefusalTarget;
  lookupSubject?: RecordedSubject;
  form: boolean;
  /** Only runAuthenticatedAction hands a handler's own result through; every other caller wraps it. */
  passThrough?: true;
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

function refusalForAudit(
  op: Operation,
  raw: unknown,
  outcome: unknown,
  code: unknown,
  actor: RefusalActor | null,
  snapshotted: boolean
) {
  const options = { form: op.form, actorId: actor?.actorId ?? null, snapshotted };
  const mark = takeRefusalMark(outcome);
  const subject = targetSubject(op.refusalTarget, raw, options) ?? op.subject;
  const lookup = typeof mark === 'object' ? mark : op.lookupSubject;
  const counted = isCountedSubjectType((lookup ?? subject)?.type);
  const refusalCode = refusalCodeFor(code, mark, counted, op.mandatoryRefusal);
  if (!refusalCode) return null;
  let recorded = { type: (lookup ?? subject)?.type ?? 'unknown' } as RecordedSubject;
  if (actor && subject && !lookup) recorded = extractSubject(subject, raw, options);
  if (actor && lookup) recorded = lookup;
  const reason = ownValue(outcome, failureBrand) === true ? ownValue(outcome, 'reason') : undefined;
  assertPristineObjectPrototype();
  return {
    __proto__: null,
    operation: op.name,
    basis: op.basis.kind,
    code: refusalCode,
    subject: recorded,
    ...(reason === 'cross_tenant' ? ({ reason } as const) : {}),
  } as const;
}

function isLegacyResult<T>(op: Operation, value: unknown): value is ActionSuccess<T> | ActionError {
  return (
    op.passThrough === true &&
    !!value &&
    typeof value === 'object' &&
    ('success' in value || 'error' in value)
  );
}

async function finalizeLegacyResult<T>(
  op: Operation,
  raw: unknown,
  result: ActionSuccess<T> | ActionError,
  actor: RefusalActor | null
) {
  try {
    if (result.success !== true) {
      // A legacy result is the handler's own object: its code is read as the caller reads it.
      const refusal = refusalForAudit(op, raw, result, result.code, actor, false);
      if (refusal) await recordRefusal(refusal, actor);
    }
  } catch (error) {
    return finalize<T>(op, raw, failureOfThrown(error, op.name), actor);
  }
  assertPristineObjectPrototype();
  return result;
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
    if (isLegacyResult<T>(op, outcome)) return finalizeLegacyResult(op, raw, outcome, actor);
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
  refusalTarget?: RefusalTarget;
  readOnlySession: boolean;
  handler: (input: z.output<S>, ctx: ProtectedActionContext) => Promise<T | ActionFailure>;
};

export async function runProtected<S extends z.ZodType, T>(
  def: ProtectedDefinition<S, T>,
  raw: unknown,
  form: boolean
): Promise<ActionSuccess<T> | ActionError> {
  assertPristineObjectPrototype();
  const { name, basis, subject, refusalTarget } = def;
  const op: Operation = { name, basis, subject, refusalTarget, form };
  let actor: RefusalActor | null = null;
  let outcome: T | ActionFailure;
  let snapshotted = false;
  try {
    const auth = await authenticate(
      def.readOnlySession ? authorizeReadOnlySessionTenant : authorizeSessionTenant
    );
    assertPristineObjectPrototype();
    actor = auth.actor;
    const failure = auth.kind === 'refused' ? auth.failure : checkBasis(basis, auth.ctx.session);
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
          const options = { form: false, actorId: auth.actor.actorId };
          const selected = targetSubject(refusalTarget, guarded.value, options) ?? subject;
          op.lookupSubject = extractSubject(selected, guarded.value, options);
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
