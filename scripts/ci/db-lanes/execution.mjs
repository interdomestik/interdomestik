import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { run } from 'node:test';

export function readExecution(filename) {
  let source;
  try {
    source = readFileSync(filename, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Execution report is missing');
    throw error;
  }
  if (!source.trim()) throw new Error('Execution report is empty');
  let report;
  try {
    report = JSON.parse(source);
  } catch {
    throw new Error('Execution report has invalid JSON');
  }
  if (typeof report?.complete !== 'boolean' || !Array.isArray(report.files)) {
    throw new TypeError('Execution report has an invalid shape');
  }
  return report;
}

export function checkExecution(expected, report) {
  const errors = [];
  if (!expected.length) errors.push('empty selection');
  if (!report.complete) errors.push('incomplete test run');
  const pending = new Set(expected);
  const seen = new Set();
  for (const result of report.files) {
    const file = result?.file;
    if (seen.has(file)) errors.push(`duplicate result: ${file}`);
    else if (!pending.delete(file)) errors.push(`unexpected result: ${file}`);
    seen.add(file);
    if (!Number.isSafeInteger(result?.passed) || result.passed <= 0) {
      errors.push(`no passing cases: ${file}`);
    }
    for (const key of ['failed', 'skipped', 'todo', 'cancelled', 'retried']) {
      if (result?.[key] !== 0) errors.push(`${key} cases or invalid count: ${file}`);
    }
  }
  for (const file of pending) errors.push(`missing result: ${file}`);
  return errors;
}

function reportNodeOutput(type, data, abort) {
  if (type === 'test:stdout') {
    for (const line of data.message.split('\n')) {
      if (/^pool-proof: child [a-z-]+ [a-f0-9-]{36} \d+ 1 1 \d+ \d+$/u.test(line))
        console.log(line);
    }
  }
  if (type === 'test:stderr' || type === 'test:fail') {
    const reason = String(data.message ?? data.details?.error?.message ?? '');
    for (const hit of reason.matchAll(/pool-proof: [a-zA-Z0-9 .,_/-]+/gu)) {
      console.error(hit[0]);
      abort?.abort();
    }
  }
}

export async function nodeExecution(
  root,
  selected,
  execArgv,
  { abortOnProofFailure = false } = {}
) {
  if (!selected.length) return { complete: false, files: [] };
  const files = [];
  let complete = false;
  const abort = abortOnProofFailure ? new AbortController() : undefined;
  for await (const { type, data } of run({
    files: selected.map(file => join(root, file)),
    concurrency: 1,
    signal: abort?.signal,
    execArgv,
  })) {
    reportNodeOutput(type, data, abort);
    if (type !== 'test:summary') continue;
    if (data.file) {
      const { passed, failed, skipped, todo, cancelled } = data.counts;
      files.push({
        file: relative(root, data.file),
        passed,
        failed,
        skipped,
        todo,
        cancelled,
        retried: 0,
      });
    } else {
      complete = data.success;
    }
  }
  // Abort drains the child first. A receipt written before the failure must
  // never let this batch advance to another file.
  if (abort?.signal.aborted) throw new Error('pool-proof: child failed ' + selected[0]);
  return { complete, files };
}
