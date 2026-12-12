import assert from 'node:assert/strict';
import { contention } from './contention.mjs';
import { withDisposableClient } from '../../../packages/database/src/disposable-client.ts';
import { provisionE2eRuntimeRole } from '../../e2e-runtime-role.mjs';
import { checkClient } from './observer.mjs';

const adminUrl = process.env.DATABASE_URL;
const runtime = await provisionE2eRuntimeRole({ adminUrl });
for (const url of [adminUrl, runtime]) {
  for (const max of [1, 4]) {
    await withDisposableClient(url, { max, applicationName: 'pool_contention' }, async pool => {
      if (max === 4) pool.options.max = 1;
      checkClient(pool, 'fixture', 1);
      if (max === 1) await contention(pool);
      else await assert.rejects(contention(pool), /capacity violation/u);
    });
  }
}
console.log(
  'pool-proof: both cap-one drivers waited and resumed, both disguised four-connection drivers refused'
);
