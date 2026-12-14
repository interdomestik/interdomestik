import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonical, requireProof, validate } from './observer.mjs';

export function supervise(files, env = process.env) {
  const run = randomUUID();
  if (!files.length || new Set(files).size !== files.length)
    throw new Error('pool-proof: invalid selectors');
  requireProof({ ...env, POOL_PROOF_RUN: run, POOL_PROOF_DIR: tmpdir() }, run);
  const dir = mkdtempSync(join(tmpdir(), 'restricted-'));
  const bindings = { ...env, POOL_PROOF_RUN: run, POOL_PROOF_DIR: dir, DB_MAX_CONNECTIONS: '1' };
  requireProof(bindings, run);
  const preload = new URL('./preload.mjs', import.meta.url);
  preload.searchParams.set('run', run);
  const expected = files.map(file => ({ child: file, file, phase: 'test', run }));
  return {
    env: {
      ...bindings,
      NODE_OPTIONS: [env.NODE_OPTIONS, '--import=' + preload.href].filter(Boolean).join(' '),
    },
    preload: preload.href,
    checkFile(file, applicationFiles) {
      const item = expected.find(entry => entry.file === file);
      if (!item) throw new Error('pool-proof: unexpected selector ' + file);
      validate(dir, item, applicationFiles.has(file));
    },
    accept(applicationFiles) {
      for (const item of expected) {
        const receipt = validate(dir, item, applicationFiles.has(item.file));
        console.log(
          'pool-proof',
          item.file,
          receipt.pid,
          receipt.pair ?? 'direct SQL',
          receipt.overlap ?? ''
        );
      }
    },
    close: () => rmSync(dir, { recursive: true, force: true }),
  };
}

// Explicit children do not depend on NODE_OPTIONS or inherited credentials.
export function childProof(path, phase, env) {
  const dir = process.env.POOL_PROOF_DIR ?? mkdtempSync(join(tmpdir(), 'restricted-child-'));
  const run = process.env.POOL_PROOF_RUN ?? randomUUID();
  const child = randomUUID();
  const file = canonical(path);
  const preload = new URL('./preload.mjs', import.meta.url);
  preload.search = new URLSearchParams({ run, child, phase }).toString();
  const final = {
    ...env,
    // Vehicle children deliberately start with a minimal environment.
    TMPDIR: tmpdir(),
    REQUIRE_RLS_POOL_OF_ONE: '1',
    REQUIRE_RLS_INTEGRATION: '1',
    DB_MAX_CONNECTIONS: '1',
    POOL_PROOF_RUN: run,
    POOL_PROOF_DIR: dir,
    POOL_PROOF_CHILD: child,
    POOL_PROOF_PHASE: phase,
  };
  requireProof(final, run);
  let reported = false;
  return {
    expected: { run, child, file, phase },
    env: final,
    args: ['--import', preload.href],
    accept(pid) {
      if (!pid) throw new Error('pool-proof: missing child pid');
      const receipt = validate(dir, { run, file, child, phase, pid });
      const url = new URL(env.DATABASE_URL_RLS);
      if (
        receipt.login !== decodeURIComponent(url.username) ||
        receipt.database !== decodeURIComponent(url.pathname.slice(1))
      )
        throw new Error('pool-proof: wrong child target');
      if (!reported) {
        console.log(
          'pool-proof: child',
          phase,
          child,
          pid,
          receipt.pair.admin,
          receipt.pair.rls,
          receipt.adminPid ?? receipt.owner.pid,
          receipt.runtime.pid
        );
        reported = true;
      }
      return receipt;
    },
  };
}
