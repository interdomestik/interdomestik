// One small machine route per guard, and planted gaps: each replaces one text of the passing files.
import assert from 'node:assert/strict';
import test from 'node:test';

import { routeProblems } from './forecast.mjs';
import { tree } from './harness.mjs';

export const D = 'apps/web/src/app/api/hook';
const entryOf = extra => ({
  id: 'hook',
  kind: 'route',
  module: `${D}/route.ts`,
  method: 'POST',
  effect: 'runEffect',
  deniedTest: { path: `${D}/route.test.ts`, title: 'refuses' },
  writes: true,
  closedBy: null,
  source: 'fixture',
  ...extra,
});
const EFFECT = { [`${D}/_core.ts`]: 'export async function runEffect(v?: unknown) {}\n' };
export const testOf = (body, head = '') => `import { expect, it, vi } from 'vitest';
import { POST } from './route';
const effect = vi.fn();
vi.mock('./_core', () => ({ runEffect: effect }));
${head}
it('refuses', async () => {
${body}
  expect(effect).not.toHaveBeenCalled();
});
`;
export const status = code =>
  `  const response = await POST(request);\n  expect(response.status).toBe(${code});`;
export const problems = (t, extra, files) =>
  routeProblems(tree(t, { ...EFFECT, ...files }), [entryOf(extra)]);

// A case replaces one text of the passing files; the replaced text has to exist.
export const planted = (name, extra, files, cases) => {
  test(`CHK-26 ${name}: passes`, t => assert.deepEqual(problems(t, extra, files), []));
  for (const [label, file, before, after, expected] of cases)
    test(`CHK-26 ${name}: refuses ${label}`, t => {
      assert.ok(files[file].includes(before), before);
      const found = problems(t, extra, {
        ...files,
        [file]: files[file].replace(before, () => after),
      });
      assert.ok(
        found.some(problem => expected.test(problem)),
        found.join('; ') || 'no finding'
      );
    });
};
export const ROUTE = `${D}/route.ts`;
export const TEST = `${D}/route.test.ts`;
