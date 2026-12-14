import { expect, afterAll } from 'vitest';
import { canonical, install } from './observer.mjs';
const proof = install({
  run: process.env.POOL_PROOF_RUN,
  file: canonical(expect.getState().testPath),
});
afterAll(() => proof.finish());
