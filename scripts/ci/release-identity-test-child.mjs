import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Scratch-only child-process runner client. `config.key` is the pinned verification key.
const RUNNER = join(dirname(fileURLToPath(import.meta.url)), 'release-identity-test-runner.mjs');

// Child-process runner: one door invocation with named pause points.
export function startRunner(w, request, config) {
  const id = `${process.pid}-${Date.now()}-${randomBytes(3).toString('hex')}`;
  const envelopeFile = join(w.root, `envelope-${id}.json`);
  const signatureFile = join(w.root, `envelope-${id}.sig`);
  writeFileSync(envelopeFile, request.bytes);
  writeFileSync(signatureFile, request.signature);
  const settings = {
    root: w.root,
    storeDir: w.storeDir,
    envelopeFile,
    signatureFile,
    effects: w.effects,
    ...config,
  };
  const child = spawn(process.execPath, [RUNNER, JSON.stringify(settings)], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const lines = [];
  const waiters = [];
  let buffer = '';
  child.stdout.on('data', chunk => {
    buffer += chunk;
    for (;;) {
      const at = buffer.indexOf('\n');
      if (at < 0) break;
      lines.push(buffer.slice(0, at));
      buffer = buffer.slice(at + 1);
    }
    for (const waiter of [...waiters]) waiter();
  });
  const exited = new Promise(resolve =>
    child.once('exit', (code, signal) => resolve({ code, signal }))
  );
  const waitFor = (pattern, ms = 15_000) =>
    new Promise((resolve, reject) => {
      const check = () => {
        const found = lines.find(line => pattern.test(line));
        if (found === undefined) return;
        clearTimeout(timer);
        waiters.splice(waiters.indexOf(check), 1);
        resolve(found);
      };
      const timer = setTimeout(() => {
        waiters.splice(waiters.indexOf(check), 1);
        reject(new Error(`timeout waiting for ${pattern}; saw ${lines.join(' | ')}`));
      }, ms);
      waiters.push(check);
      check();
    });
  const finish = async (ms = 15_000) => {
    const timer = setTimeout(() => child.kill('SIGKILL'), ms);
    const result = await exited;
    clearTimeout(timer);
    return result;
  };
  return { child, lines, waitFor, exited, finish, go: () => child.stdin.write('go\n') };
}

export const effectsOf = w =>
  readdirSync(w.effects)
    .filter(n => n.startsWith('effect.'))
    .sort();
