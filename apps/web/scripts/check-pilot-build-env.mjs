import { createRequire } from 'node:module';
import { require as requireTypeScript } from 'tsx/cjs/api';
import { publicPilotEnvNames, refusedPilotEnvNames } from '../src/lib/pilot-env-refusals.mjs';

// Use the env loader installed with Next so the build and preflight see the same precedence.
const requireFromNext = createRequire(import.meta.resolve('next/package.json'));
const { loadEnvConfig } = requireFromNext('@next/env');
const { hasPositiveProductionSignal } = requireTypeScript(
  '../src/lib/runtime-environment.ts',
  import.meta.url
);

process.env.NODE_ENV ||= 'production';
process.env.NEXT_RUNTIME = 'nodejs';
const { combinedEnv } = loadEnvConfig(process.cwd(), false, {
  info() {},
  error() {
    throw new Error('Could not load the Next.js build environment.');
  },
});
if (process.env.RELEASE_PREPARATION_BUILD) {
  const { fileURLToPath } = await import('node:url');
  const { finishBuildStamp } = await import('../../../scripts/ci/release-identity/build.mjs');
  finishBuildStamp(fileURLToPath(new URL('../../../', import.meta.url)), combinedEnv);
}
const refused = refusedPilotEnvNames(combinedEnv);
process.stdout.write(JSON.stringify(publicPilotEnvNames(refused)));

if (hasPositiveProductionSignal(combinedEnv) && refused.length > 0) {
  console.error(`Production build refuses ${refused.join(', ')}`);
  process.exitCode = 1;
}
