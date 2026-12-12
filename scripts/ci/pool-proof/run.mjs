import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkExecution, nodeExecution, readExecution } from '../db-lanes/execution.mjs';
import { supervise } from './supervisor.mjs';
import { canonical, root } from './observer.mjs';
import { inspectSelection } from './provenance.mjs';

async function runNodeFiles(cwd, files, proof, application) {
  const loader = createRequire(join(cwd, 'package.json')).resolve('tsx');
  // Drain one isolated child before admitting the next. Node only writes a
  // direct-SQL receipt at exit, so validation during test:summary is too early.
  const execArgv = ['--import', proof.preload, '--import', loader];
  const result = { complete: true, files: [] };
  await files.reduce(async (previous, file) => {
    await previous;
    const report = await nodeExecution(root, [file], execArgv, { abortOnProofFailure: true });
    proof.checkFile(file, application);
    result.complete &&= report.complete;
    result.files.push(...report.files);
  }, Promise.resolve());
  return result;
}

export async function execute(args, cwd, env = process.env) {
  const files = args
    .filter(value => value.endsWith('.test.ts') || value.endsWith('.test.tsx'))
    .map(value => canonical(resolve(cwd, value)));
  const analysis = inspectSelection(files);
  const proof = supervise(files, env);
  const original = process.env;
  const start = process.cwd();
  try {
    if (
      analysis.application.size &&
      env.DATABASE_URL &&
      (!env.DATABASE_URL_RLS || env.DATABASE_URL_RLS === env.DATABASE_URL)
    ) {
      const { provisionE2eRuntimeRole } = await import('../../e2e-runtime-role.mjs');
      proof.env.DATABASE_URL_RLS = await provisionE2eRuntimeRole({ adminUrl: env.DATABASE_URL });
    }
    const report = join(proof.env.POOL_PROOF_DIR, 'results.json');
    let result;
    if (args[0] === 'vitest') {
      const config = join(proof.env.POOL_PROOF_DIR, 'proof.config.mjs');
      const originalConfig = join(
        cwd,
        existsSync(join(cwd, 'vitest.config.ts')) ? 'vitest.config.ts' : 'vitest.config.mjs'
      );
      // Load each existing project configuration unchanged outside the proof run.
      writeFileSync(
        config,
        [
          'import project from ' + JSON.stringify(originalConfig) + ';',
          'const test = project.test;',
          'test.isolate = true;',
          'test.sequence = { ...test.sequence, setupFiles: "list" };',
          'test.setupFiles = [' +
            JSON.stringify(join(root, 'scripts/ci/pool-proof/vitest.mjs')) +
            ', ...[test.setupFiles ?? []].flat()];',
          'export default project;',
        ].join('\n'),
        { flag: 'wx' }
      );
      const child = spawnSync(
        process.execPath,
        [
          '--import',
          proof.preload,
          join(cwd, 'node_modules/vitest/vitest.mjs'),
          ...args.slice(1),
          '--config',
          config,
          '--retry=0',
          '--reporter=default',
          '--reporter',
          join(root, 'scripts/ci/db-lanes/vitest-reporter.mjs'),
        ],
        {
          cwd,
          stdio: 'inherit',
          env: { ...proof.env, DB_LANES_ROOT: root, DB_LANES_REPORT: report },
        }
      );
      result = readExecution(report);
      result.complete &&= child.status === 0;
    } else if (args[0] === 'tsx' && args[1] === '--test') {
      process.chdir(cwd);
      process.env = proof.env;
      result = await runNodeFiles(cwd, files, proof, analysis.application);
    } else throw new Error('pool-proof: unsupported runner');
    const errors = checkExecution(files, result);
    console.log('pool-proof: runner results', JSON.stringify(result));
    if (analysis.errors.length) for (const error of analysis.errors) console.error(error);
    proof.accept(analysis.application);
    if (analysis.errors.length || errors.length)
      throw new Error([...analysis.errors, ...errors].join('\n'));
    return result;
  } finally {
    process.env = original;
    process.chdir(start);
    proof.close();
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  await execute(process.argv.slice(2), process.cwd());
