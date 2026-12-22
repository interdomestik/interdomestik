import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { ensureTenantId, ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';

import { requireMemberAcceptance } from './privacy/require-member-acceptance';
import { isOwnReadable, ownKeys, ownValue, type Refuse } from './safe-action.check-def';
import { actionFailure, isActionFailure, type ActionFailure } from './safe-action.failure';
import { assertPristineObjectPrototype, buildInputGuard } from './safe-action.guard';
import { checkControlFlow } from './safe-action.recheck';
import type { ProtectedActionContext } from './safe-action.types';
import { readParams, readQuery } from './safe-route.input';
import { multipartMedia, readMultipart, type MultipartBody } from './safe-route.multipart-input';
import type { RouteBasis, RouteContext } from './safe-route';
import type { AuthorizedSession } from './tenant-authority.server';

type Admission = Readonly<{
  claimId: string;
  branch: 'office' | 'self';
  branchId: string | null;
}>;
export type MultipartDefinition<T> = {
  name: string;
  mode: 'multipart';
  method: 'POST';
  basis: { kind: 'officeOrSelf' };
  subject: { type: 'claim'; from: 'query.claimId' };
  rateLimit: { limit: number; windowSeconds: number };
  preflight: (input: Admission, ctx: ProtectedActionContext) => Promise<true | ActionFailure>;
  handler: (
    input: Admission & { body: MultipartBody },
    ctx: ProtectedActionContext
  ) => Promise<T | ActionFailure>;
};

export type CapturedMultipart = Readonly<
  Omit<MultipartDefinition<unknown>, 'subject'> & {
    subject: { type: 'claim'; from: 'claimId' };
    subjectFrom: readonly ['query', 'claimId'];
  }
>;

export function captureMultipart(
  definition: object,
  name: string,
  rateLimit: CapturedMultipart['rateLimit'] | null,
  refuse: Refuse
): CapturedMultipart {
  const basis = ownValue(definition, 'basis');
  const subject = ownValue(definition, 'subject');
  const preflight = ownValue(definition, 'preflight');
  const handler = ownValue(definition, 'handler');
  if (
    ownValue(definition, 'mode') !== 'multipart' ||
    ownValue(definition, 'method') !== 'POST' ||
    !rateLimit
  ) {
    return refuse('multipart requires a rate-limited POST');
  }
  if (
    !isOwnReadable(basis) ||
    ownKeys(basis).length !== 1 ||
    ownValue(basis, 'kind') !== 'officeOrSelf'
  ) {
    return refuse('multipart requires the exact officeOrSelf basis');
  }
  if (
    ownValue(subject, 'type') !== 'claim' ||
    ownValue(subject, 'from') !== 'query.claimId' ||
    ['params', 'query', 'body', 'maxBodyBytes'].some(key => Object.hasOwn(definition, key))
  ) {
    return refuse('multipart has a fixed claim selector, form schema and limits');
  }
  if (
    typeof preflight !== 'function' ||
    !isOwnReadable(preflight) ||
    typeof handler !== 'function' ||
    !isOwnReadable(handler)
  )
    return refuse('multipart requires preflight and handler');
  return Object.freeze({
    name,
    mode: 'multipart',
    method: 'POST',
    rateLimit,
    subject: Object.freeze({ type: 'claim', from: 'claimId' }),
    subjectFrom: ['query', 'claimId'] as const,
    basis: Object.freeze({ kind: 'officeOrSelf' }),
    preflight: preflight as CapturedMultipart['preflight'],
    handler: handler as CapturedMultipart['handler'],
  });
}

// Check identity before attributing even a refusal to a tenant or actor.
export function matchesMultipartSession({ session, authority }: AuthorizedSession) {
  const { purpose, principal, tenantId, accessTenantId } = readTenantAuthority(authority);
  const { user } = session;
  return (
    purpose === 'session' &&
    principal !== null &&
    principal.userId === user.id &&
    principal.role === (user.role ?? null) &&
    principal.branchId === (user.branchId ?? null) &&
    tenantId === accessTenantId &&
    accessTenantId === ensureTenantId(session)
  );
}

const OFFICE = [ROLES.staff, ROLES.admin, ROLES.tenant_admin, ROLES.super_admin] as const;
export function multipartBasis(role: string): RouteBasis {
  // checkBasis applies the explicit allowlist to every non-self role.
  return role === ROLES.member || role === 'user'
    ? { kind: 'self' }
    : { kind: 'role', roles: OFFICE };
}

const selectorGuard = buildInputGuard(
  z.strictObject({
    params: z.strictObject({}),
    query: z.strictObject({ claimId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u) }),
  }),
  {
    operation: 'multipart.selector',
    basisKind: 'self',
    form: false,
    subjectFrom: ['query', 'claimId'],
    objectParts: ['params', 'query'],
  }
);

async function readSelector(request: Request, context: RouteContext) {
  const query = readQuery(request, selectorGuard.fieldKind);
  if ('failure' in query) return null;
  const params = await readParams(context);
  const result = await selectorGuard.run({ ...params, ...query }, false);
  assertPristineObjectPrototype();
  if (result.kind === 'thrown') throw result.error;
  if (result.kind !== 'value') return null;
  const claimId = ownValue(ownValue(result.value, 'query'), 'claimId');
  return typeof claimId === 'string' ? claimId : null;
}

export async function runMultipart(
  route: CapturedMultipart,
  request: Request,
  context: RouteContext,
  ctx: ProtectedActionContext,
  basis: RouteBasis
): Promise<{ outcome: unknown; subject?: Admission; locale?: string }> {
  let admission: Admission | undefined;
  try {
    const media = multipartMedia(request.headers);
    if (!media) return { outcome: actionFailure('UNSUPPORTED_MEDIA_TYPE') };
    if (basis.kind === 'self') {
      const refusal = await requireMemberAcceptance(ctx.authority);
      if (refusal !== null) {
        return {
          outcome: actionFailure(
            refusal?.code === 'acceptance_required' ? 'FORBIDDEN' : 'SERVICE_UNAVAILABLE'
          ),
        };
      }
    }
    assertPristineObjectPrototype();
    const claimId = await readSelector(request, context);
    if (!claimId) return { outcome: actionFailure('VALIDATION_ERROR') };
    const selected = Object.freeze({
      claimId,
      branch: basis.kind === 'self' ? 'self' : 'office',
      branchId: readTenantAuthority(ctx.authority).principal!.branchId,
    } as const);
    const decision = await route.preflight(selected, ctx);
    assertPristineObjectPrototype();
    if (decision !== true) {
      return {
        outcome: isActionFailure(decision) ? decision : actionFailure('SERVICE_UNAVAILABLE'),
      };
    }
    admission = selected;
    const input = await readMultipart(request, media, claimId);
    assertPristineObjectPrototype();
    if ('failure' in input) {
      const locale =
        input.locale ?? request.headers.get('accept-language')?.split(/[-,;]/u)[0] ?? 'en';
      return { outcome: input.failure, subject: admission, locale };
    }
    const outcome = await route.handler({ ...admission, body: input.body }, ctx);
    assertPristineObjectPrototype();
    return { outcome, subject: admission, locale: input.body.locale };
  } catch (error) {
    checkControlFlow(error);
    console.error('[SafeRoute] multipart dependency unavailable', {
      operation: route.name,
      correlationId: crypto.randomUUID(),
    });
    return {
      outcome: actionFailure('SERVICE_UNAVAILABLE'),
      ...(admission && { subject: admission }),
    };
  }
}
