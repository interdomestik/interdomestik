import '@/lib/auth/better-auth-local-mocks.test-support';
import { PASSWORD, signIn, type LocalAuth } from '@/lib/auth/better-auth-sqlite.test-support';
import { vi } from 'vitest';
import { bindHeaders } from './import-request.test-support';

vi.mock('@/lib/auth', async () => {
  const { localAuth } = await import('@/lib/auth/better-auth-sqlite.test-support');
  return localAuth({ store: 'drizzle-sqlite' });
});
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  readActiveTenantId: (tenant: string) => Promise.resolve(tenant),
}));
vi.mock('@interdomestik/database/db', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database/db')>()),
  assertRlsConnectionRoleReady: () => Promise.resolve(),
}));

const url = (user: string) =>
  `postgresql://${user}:synthetic-test-password@127.0.0.1:5432/interdomestik_test`;

export function stubImportSessionEnv(extra: Record<string, string> = {}) {
  for (const [name, value] of Object.entries({
    INTERDOMESTIK_LOCAL_E2E: '1',
    PLAYWRIGHT: '1',
    REQUIRE_RLS_INTEGRATION: '1',
    DATABASE_URL: url('setup'),
    DATABASE_URL_RLS: url('interdomestik_e2e_runtime'),
    ...extra,
  }))
    vi.stubEnv(name, value);
  for (const name of ['VERCEL', 'VERCEL_ENV', 'SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'])
    vi.stubEnv(name, undefined);
}

export async function signInImportActor(auth: LocalAuth, email: string) {
  const headers = new Headers({ cookie: (await signIn(auth, email, PASSWORD)) ?? '' });
  bindHeaders(() => headers);
}
