import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { buildAuthProviders } from '@/lib/auth/providers';

export const authOperationPrefix = 'app/api/auth/[...all]/route.ts#';

export async function discoverAuthOperations(): Promise<string[]> {
  const auth = betterAuth({
    ...buildAuthProviders({}),
    // Without a session store Better Auth enables cookie caching, which the member fence rejects.
    database: memoryAdapter({ user: [], account: [], session: [], verification: [] }),
    baseURL: 'https://example.test',
    secret: 'synthetic-test-secret-for-endpoint-metadata-only',
  });
  // Finish plugin initialization before inspecting endpoint metadata. No handler runs.
  await auth.$context;
  return Object.values(auth.api).flatMap(endpoint => {
    if (!endpoint.path) return [];
    const methods = endpoint.options.method;
    if (!methods) throw new Error(`Better Auth operation lacks an HTTP method: ${endpoint.path}`);
    return [methods].flat().map(method => `${authOperationPrefix}${method} ${endpoint.path}`);
  });
}
