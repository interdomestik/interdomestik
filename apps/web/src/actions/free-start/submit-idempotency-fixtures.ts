export type RequestCase = { name: string; headers: Record<string, string>; defaultTenant: string };

function requestCase(
  name: string,
  headers: Record<string, string>,
  defaultTenant = ''
): RequestCase {
  return { name, headers, defaultTenant };
}

// Each request is admitted on the one door to the KS default tenant. Foreign rows must remain
// invisible even when they hold the globally unique idempotency key.
export const REQUEST_CASES: readonly RequestCase[] = [
  requestCase('door host', { host: 'interdomestik.localhost' }, 'tenant_ks'),
  requestCase(
    'door forwarded host with port',
    {
      host: 'interdomestik.127.0.0.1.nip.io:3000',
      'x-forwarded-host': 'INTERDOMESTIK.127.0.0.1.nip.io:3000',
    },
    'tenant_ks'
  ),
  requestCase(
    'neutral host with KS default',
    { host: 'interdomestik.127.0.0.1.nip.io' },
    'tenant_ks'
  ),
];

export function viaEachRequest<T extends { name: string }>(
  cases: readonly T[]
): Array<T & { request: RequestCase; via: string }> {
  return cases.flatMap(entry =>
    REQUEST_CASES.map(request => ({ ...entry, request, via: request.name }))
  );
}
