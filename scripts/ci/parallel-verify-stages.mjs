import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, createReadStream, mkdirSync, mkdtempSync, openSync } from 'node:fs';
import path from 'node:path';
import { runDetachedCommand } from './run-detached-command.mjs';

// Reap every sibling before returning an error. In particular, a red KS must not
// terminate MK or tear its database down while it is still writing the report.
export async function joinStages(...tasks) {
  const results = await Promise.allSettled(tasks.map(task => Promise.resolve().then(task)));
  const failed = results.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
}

export function stageLogger(root) {
  const base = path.join(root, '.tmp', 'verify-parallel');
  mkdirSync(base, { recursive: true });
  const logs = mkdtempSync(path.join(base, 'run-'));
  console.log(`[parallel] logs ${logs}`);
  return async (name, command, args, env) => {
    const file = path.join(logs, `${name}.log`);
    const logFd = openSync(file, 'wx', 0o600);
    const started = Date.now();
    console.log(`[parallel] ${new Date().toISOString()} start ${name}`);
    let status = 0;
    try {
      await runDetachedCommand(command, args, { cwd: root, env, logFd });
    } catch (error) {
      status = error.exitCode ?? 1;
      throw error;
    } finally {
      closeSync(logFd);
      console.log(`[parallel] ${name} exit=${status} ms=${Date.now() - started} log=${file}`);
      for await (const chunk of createReadStream(file)) {
        if (!process.stdout.write(chunk)) await once(process.stdout, 'drain');
      }
    }
  };
}

// Sample numeric fields only. RSS includes shared pages and excludes Docker's VM.
// A missing sample is not a zero measurement or a reason to override a gate result.
export function treeRssKiB(listing, root) {
  const children = new Map();
  for (const row of listing.trim().split('\n')) {
    const [pid, parent, rss] = row.trim().split(/\s+/u).map(Number);
    if (![pid, parent, rss].every(Number.isInteger)) throw new Error('Invalid process sample');
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push({ pid, rss });
  }
  let total = 0;
  const queue = new Set([root]);
  for (const parent of queue) {
    for (const { pid, rss } of children.get(parent) ?? []) {
      if (queue.has(pid)) continue;
      total += rss;
      queue.add(pid);
    }
  }
  return total;
}

export function monitorRss() {
  let peak = 0;
  const timer = setInterval(() => {
    try {
      const listing = execFileSync('/bin/ps', ['-A', '-o', 'pid=,ppid=,rss='], {
        encoding: 'utf8',
        timeout: 2000,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      peak = Math.max(peak, treeRssKiB(listing, process.pid));
    } catch {
      clearInterval(timer);
      console.warn('[parallel] RSS sampling interrupted');
    }
  }, 5000);
  timer.unref();
  return () => {
    clearInterval(timer);
    console.log(
      `[parallel] peak sampled child RSS MiB=${peak ? Math.ceil(peak / 1024) : 'unknown'}`
    );
  };
}
