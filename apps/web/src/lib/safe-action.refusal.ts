import { writeAuditEvent, type AuditWriteOutcome } from '@/lib/audit.core';
import { safeExceptionType } from '@/lib/observability/sentry-error-labels';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import * as Sentry from '@sentry/nextjs';

import { opaqueId } from './opaque-id';
import { hasReadableFormDataPrototype, isOwnReadable, ownValue } from './safe-action.check-def';
import { assertPristineObjectPrototype, checkControlFlow } from './safe-action.recheck';
import { FAILURE_CODES, type FailureCode } from './safe-action.failure';
import {
  REFUSAL_CODES,
  type ActionSubject,
  type RecordedSubject,
  type RefusalTarget,
} from './safe-action.types';

const formGetAll = FormData.prototype.getAll;

export type RefusalActor = {
  authority: TenantAuthority;
  actorId: string;
  actorRole: string | null;
};

export type Refusal = {
  operation: string;
  basis: string;
  code: FailureCode;
  subject: RecordedSubject;
  reason?: 'cross_tenant';
};

function readRawValue(
  rawInput: unknown,
  from: string,
  form: boolean,
  snapshotted: boolean
): unknown {
  if (form && !snapshotted) {
    if (!hasReadableFormDataPrototype(rawInput)) return undefined;
    const values: FormDataEntryValue[] = Reflect.apply(formGetAll, rawInput, [from]);
    return values.length === 1 ? values[0] : undefined;
  }
  if (typeof rawInput !== 'object') return undefined;
  const value = ownValue(rawInput, from);
  if (form && isOwnReadable(value) && Array.isArray(value)) {
    return ownValue(value, 'length') === 1 ? ownValue(value, 0) : undefined;
  }
  return value;
}

type SubjectRead = { form: boolean; actorId: string | null; snapshotted?: boolean };

export function targetSubject(
  target: RefusalTarget | undefined,
  raw: unknown,
  options: SubjectRead
): RefusalTarget | undefined {
  if (!target?.optional) return target;
  const value = subjectValue(target.from, raw, options);
  return typeof value === 'string' && value.trim() === '' ? undefined : target;
}

function subjectValue(from: string, raw: unknown, { form, snapshotted }: SubjectRead): unknown {
  try {
    return readRawValue(raw, from, form, snapshotted ?? false);
  } catch (error) {
    checkControlFlow(error);
    return undefined;
  }
}

/**
 * Read the declared field without executing request code. The handler path supplies its validated
 * input and earlier denials supply the submitted input. A malformed target is `unknown`.
 */
export function extractSubject(
  subject: ActionSubject,
  rawInput: unknown,
  options: SubjectRead
): RecordedSubject {
  if (subject.type === 'none') return { type: 'none' };
  if (subject.type === 'self') return { type: 'self', id: options.actorId };
  return { type: subject.type, id: opaqueId(subjectValue(subject.from, rawInput, options)) };
}

const knownCodes: ReadonlySet<string> = new Set([...REFUSAL_CODES, ...FAILURE_CODES]);

function recordWriteFailure(refusal: Refusal, error: unknown, mandatory: boolean): void {
  // The insert has no framework signal to give: whatever it throws is reported, and the denial stands.
  const details = {
    operation: refusal.operation,
    // A legacy result may have put anything there: a report names known codes only.
    code: knownCodes.has(refusal.code) ? refusal.code : 'other',
    errorName: safeExceptionType(ownValue(error, 'name')),
  };
  if (mandatory) {
    console.error('[SafeRoute] mandatory refusal audit unavailable', {
      ...details,
      correlationId: crypto.randomUUID(),
    });
    return;
  }
  const message = '[SafeAction] refusal record failed';
  Sentry.captureException(new Error(message), { extra: details });
  console.error(message, details);
}

/**
 * Records one refusal (trigger (a) of DIRECTION 6.4). With an authority: one audit row under the
 * caller's own tenant, without request headers. Without one: no database write, one log line that
 * never carries the subject id. Mandatory refusals report an unavailable audit dependency
 * without forwarding a potentially sensitive exception to telemetry.
 */
export async function recordRefusal(
  refusal: Refusal,
  actor: RefusalActor | null,
  mandatory = false
): Promise<AuditWriteOutcome> {
  assertPristineObjectPrototype();
  if (!actor) {
    console.warn('[SafeAction] refused', {
      operation: refusal.operation,
      code: refusal.code,
      basis: refusal.basis,
      subjectType: refusal.subject.type,
    });
    assertPristineObjectPrototype();
    return { ok: true };
  }
  const reason = ownValue(refusal, 'reason');
  const metadata = {
    __proto__: null,
    code: refusal.code,
    basis: refusal.basis,
    subject: { __proto__: null, ...refusal.subject },
    ...(reason === 'cross_tenant' ? { reason } : {}),
  };
  const argument = {
    __proto__: null,
    authority: actor.authority,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    action: 'action.refused',
    entityType: 'server_action',
    entityId: refusal.operation,
    metadata,
  };
  let outcome: Awaited<ReturnType<typeof writeAuditEvent>>;
  try {
    assertPristineObjectPrototype();
    outcome = await writeAuditEvent(argument);
    assertPristineObjectPrototype();
  } catch (error) {
    checkControlFlow(error);
    outcome = { ok: false, error };
  }
  if (outcome?.ok !== true) {
    recordWriteFailure(refusal, outcome?.error, mandatory);
    return { ok: false, error: outcome?.error };
  }
  assertPristineObjectPrototype();
  return outcome;
}
