import { spawn } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { childProof } from './supervisor.mjs';
import { receiptPath, root } from './observer.mjs';
import { proofPath, standaloneServerPath } from './paths.mjs';

const dir = process.env.F1_BROWSER_DIR;
const path = standaloneServerPath(root, process.argv.slice(2));
if (
  !dir ||
  !process.env.F1_RUN ||
  !process.env.DATABASE_URL_RLS ||
  process.env.DATABASE_URL === process.env.DATABASE_URL_RLS ||
  process.env.DB_RLS_ROLE ||
  new URL(process.env.DATABASE_URL_RLS).username !== 'interdomestik_e2e_runtime'
)
  throw new Error('pool-proof: missing restricted standalone target');
process.env.POOL_PROOF_DIR = dir;
process.env.POOL_PROOF_RUN = process.env.F1_RUN;
const proof = childProof(path, 'server', process.env);
const write = (name, data) =>
  writeFileSync(proofPath(dir, name), JSON.stringify(data), { flag: 'wx', mode: 0o600 });
write('expected', proof.expected);
const child = spawn(process.execPath, [...proof.args, path], {
  env: proof.env,
  shell: false,
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
write('server', { pid: child.pid });
const shutdown = () => {
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
for (const stream of [child.stdout, child.stderr])
  createInterface({ input: stream }).on('line', line => {
    const hit = /F1_ACQUIRE_(cash|sponsor)\b/u.exec(line);
    if (hit && !existsSync(proofPath(dir, 'acquisition'))) {
      proof.accept(child.pid);
      write('acquisition', { kind: hit[1], pid: child.pid, at: Date.now() });
    }
  });
const deadline = Date.now() + 120000;
const timer = setInterval(() => {
  if (existsSync(receiptPath(dir, proof.expected.child))) {
    try {
      proof.accept(child.pid);
      write('attested', { pid: child.pid });
    } catch {
      shutdown();
      process.exitCode = 1;
    }
    clearInterval(timer);
  } else if (Date.now() > deadline) {
    clearInterval(timer);
    shutdown();
    process.exitCode = 1;
  }
}, 100);
child.once('exit', code => {
  clearInterval(timer);
  if (!existsSync(proofPath(dir, 'attested'))) process.exitCode = 1;
  else process.exitCode ??= code ?? 0;
});
