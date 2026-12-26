import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

// Started by runner-lists.mjs in the directory of one package, with the options of its lane. It prints
// the settings that the package changes and the files of which Vitest itself runs at least one case.

// Vitest's parser does not follow these; such a file is collected for real, with the lane's settings.
const MAY_SKIP = /\b(?:skip|skipIf|runIf|todo|only|fails)\b/u;

const entry = createRequire(join(process.cwd(), 'package.json')).resolve('vitest/node');
const { createVitest, parseCLI } = await import(entry);
const open = change =>
  createVitest('test', {
    ...parseCLI(['vitest', 'run', ...process.argv.slice(2)]).options,
    watch: false,
    ...change,
  });
const runs = module =>
  !module.errors().length &&
  [...module.children.allTests()].some(test => test.result().state !== 'skipped');

const plain = await open({ config: false });
const defaults = plain.config;
await plain.close();
const vitest = await open({});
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
process.stdout.write(
  `\n${JSON.stringify({ settings, files: [...clear], collected: doubtful.length })}\n`
);
process.exit(0);
