import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire, isBuiltin, registerHooks } from 'node:module';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const suite = new URL('../../apps/web/e2e/door-7b-hosted/', import.meta.url);
const load = createRequire(suite);
const root = join(import.meta.dirname, '../..');
const web = join(root, 'apps/web');
export const project = 'playwright.door-7b-hosted.config.ts';

function localImports(ts, options, file) {
  if (file.endsWith('.json')) return [];
  const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true);
  const paths = [];
  for (const { fileName } of importedFiles) {
    if (isBuiltin(fileName)) continue;
    const { resolvedModule } = ts.resolveModuleName(fileName, file, options, ts.sys);
    if (!resolvedModule) throw new Error('Unresolved hosted import');
    if (!resolvedModule.isExternalLibraryImport) paths.push(resolvedModule.resolvedFileName);
  }
  return paths;
}

// Playwright discovers evidence and the reporter by path. The CLI also loads
// suite modules by name, so seed the entire suite before following imports.
function hostedInputs(runner) {
  const ts = load('typescript');
  const tsconfig = join(web, 'tsconfig.json');
  const { config, error } = ts.readConfigFile(tsconfig, ts.sys.readFile);
  if (error) throw new Error('Cannot read hosted project options');
  const { options, fileNames, errors } = ts.parseJsonConfigFileContent(
    {
      ...config,
      files: [runner, project],
      include: ['e2e/door-7b-hosted/**/*.ts'],
    },
    ts.sys,
    web
  );
  if (errors.length) throw new Error('Invalid hosted project options');
  const files = new Set(fileNames);
  for (const file of files) {
    for (const dependency of localImports(ts, options, file)) files.add(dependency);
  }
  return [tsconfig, ...files].map(file => relative(root, file));
}

export function requireCleanTree(runner) {
  const changes = execFileSync(
    '/usr/bin/git',
    [
      '--literal-pathspecs',
      'status',
      '--porcelain',
      '--untracked-files=all',
      '--',
      relative(root, fileURLToPath(suite)),
      ...hostedInputs(runner),
    ],
    { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }
  );
  if (changes.length) throw new Error('Hosted inputs changed');
}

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
