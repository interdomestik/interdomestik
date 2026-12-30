// Private to the registrar. Delivery tokens never enter the tenant authority registry.
export type AuthDeliveryScope = Readonly<
  { tenantId: string; id: string } & (
    | { kind: 'password_reset' | 'activation'; subject: string }
    | { kind: 'sign_in_code'; subject: string | null }
  )
>;

declare const AUTH_DELIVERY_AUTHORITY: unique symbol;
export type AuthDeliveryAuthority = Readonly<{
  [AUTH_DELIVERY_AUTHORITY]: true;
  expiresAtMs: number;
}>;

const authDeliveries = new WeakMap<
  AuthDeliveryAuthority,
  Readonly<{
    scope: AuthDeliveryScope;
    purpose: 'auth-delivery';
    expiresAtMs: number;
  }>
>();

function requireIdentifier(value: string, label: string) {
  const identifier = typeof value === 'string' ? value : undefined;
  if (!identifier?.length || identifier !== identifier.trim()) {
    throw new Error(`Auth delivery requires an exact ${label}`);
  }
}

export function mintAuthDeliveryAuthority(binding: AuthDeliveryScope): AuthDeliveryAuthority {
  const scope = Object.freeze({ ...binding });
  requireIdentifier(scope.tenantId, 'tenantId');
  requireIdentifier(scope.id, 'delivery id');
  if (
    scope.kind !== 'password_reset' &&
    scope.kind !== 'activation' &&
    scope.kind !== 'sign_in_code'
  ) {
    throw new Error('Invalid auth delivery operation');
  }
  if (scope.subject === null) {
    if (scope.kind !== 'sign_in_code') {
      throw new Error('Auth delivery requires an exact delivery subject');
    }
  } else {
    requireIdentifier(scope.subject, 'delivery subject');
  }
  const expiresAtMs = Date.now() + 5 * 60_000;
  const tokenFields = { expiresAtMs };
  Object.setPrototypeOf(tokenFields, null);
  const token = Object.freeze(tokenFields) as AuthDeliveryAuthority;
  authDeliveries.set(
    token,
    Object.freeze({
      scope,
      purpose: 'auth-delivery',
      expiresAtMs,
    })
  );
  return token;
}

export function requireAuthDeliveryBinding(
  authority: AuthDeliveryAuthority,
  binding: AuthDeliveryScope
) {
  const delivery = authDeliveries.get(authority);
  if (delivery?.purpose !== 'auth-delivery')
    throw new Error('Unrecognized auth delivery authority');
  if (Date.now() >= delivery.expiresAtMs) throw new Error('Expired auth delivery authority');
  const { scope } = delivery;
  if (
    scope.tenantId !== binding.tenantId ||
    scope.subject !== binding.subject ||
    scope.kind !== binding.kind ||
    scope.id !== binding.id
  ) {
    throw new Error('Auth delivery binding mismatch');
  }
  return scope;
}
