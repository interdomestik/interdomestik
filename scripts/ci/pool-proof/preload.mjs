import { canonical, install, requireProof } from './observer.mjs';
const params = new URL(import.meta.url).searchParams;
const run = params.get('run');
requireProof(process.env, run);
const child = params.get('child');
if (child) {
  const phase = params.get('phase');
  if (process.env.POOL_PROOF_CHILD !== child || process.env.POOL_PROOF_PHASE !== phase)
    throw new Error('pool-proof: mismatched child envelope');
  install({ run, child, phase, file: canonical(process.argv[1]), vehicle: phase !== 'server' });
} else if (process.env.NODE_TEST_CONTEXT && process.argv[1]?.endsWith('.test.ts')) {
  const proof = install({ run, file: canonical(process.argv[1]) });
  process.once('exit', () => proof.finish());
}
