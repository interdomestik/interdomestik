import { createRequire, registerHooks } from 'node:module';
import { extname } from 'node:path';

const suite = new URL('../../apps/web/e2e/door-7b-hosted/', import.meta.url);
const load = createRequire(suite);

// Node 24 strips types natively. Resolve the runner's relative TS imports only while
// loading it synchronously. Playwright and the application retain their own resolvers.
function resolve(name, context, next) {
  if (!context.parentURL?.startsWith(suite.href) || !name.startsWith('.') || extname(name)) {
    return next(name, context);
  }
  return { ...next(name + '.ts', context), format: 'module-typescript' };
}

export function read(name) {
  const hooks = registerHooks({ resolve });
  try {
    return load('./' + name + '.ts');
  } finally {
    hooks.deregister();
  }
}
