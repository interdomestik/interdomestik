import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

// Started by runner-lists.mjs in the directory of one package, with the options of its lane. It prints
// the settings that the package changes and the files in which it selects at least one case.
// It does not execute them: a filter that applies only while VITEST is set (its command line sets that
// first), or a describe that a helper module has already skipped, is not seen here.

// Vitest's parser does not follow a condition or another name for these; a file with one of them, or
// without a case that the parser finds, is collected for real, with the lane's settings.
const MAY_SKIP = /\b(?:skip|skipIf|runIf|todo)\b/u;

const entry = createRequire(join(process.cwd(), 'package.json')).resolve('vitest/node');
const { createVitest, parseCLI } = await import(entry);
const { '--': rest, ...options } = parseCLI(['vitest', 'run', ...process.argv.slice(2)]).options;
if (rest?.length) throw new Error(`unknown options: ${rest.join(' ')}`);
const runs = module =>
  !module.errors().length &&
  [...module.children.allTests()].some(test => test.result().state !== 'skipped');

// Without the package's configuration and without the options of the lane.
const plain = await createVitest('test', { config: false, run: true, watch: false });
const defaults = plain.config;
await plain.close();
const vitest = await createVitest('test', { ...options, watch: false });
const { config } = vitest;
const settings = [...new Set([...Object.keys(defaults), ...Object.keys(config)])].filter(
  key => !isDeepStrictEqual(defaults[key], config[key])
);
const specifications = await vitest.getRelevantTestSpecifications();
const parsed = await vitest.experimental_parseSpecifications(specifications);
const clear = new Set(parsed.filter(runs).map(({ moduleId }) => moduleId));
const doubtful = specifications.filter(
  ({ moduleId }) => !clear.has(moduleId) || MAY_SKIP.test(readFileSync(moduleId, 'utf8'))
);
for (const { moduleId } of doubtful) clear.delete(moduleId);
if (doubtful.length) {
  const { testModules } = await vitest.collectTests(doubtful);
  for (const module of testModules) if (runs(module)) clear.add(module.moduleId);
}
await vitest.close();
const answer = JSON.stringify({ settings, files: [...clear], collected: doubtful.length });
// A test file may leave a timer behind, so the process is ended; the answer has to be out first.
process.stdout.write(`\n${answer}\n`, () => process.exit(0));
