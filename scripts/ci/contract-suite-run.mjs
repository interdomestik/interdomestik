#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { selectRepository } from './contract-suite-surface.mjs';
import { contractTestPlan, runParallel } from './contract-test-shards.mjs';

export function productContractSelector(root = fileURLToPath(new URL('../../', import.meta.url))) {
  const { files } = JSON.parse(
    readFileSync(resolve(root, 'scripts/ci/contract-tooling-only.json'), 'utf8')
  );
  if (!Array.isArray(files) || files.some(file => typeof file !== 'string')) {
    throw new Error('Invalid tooling-only contract file list');
  }
  const toolingOnly = new Set(files);
  return files => files.filter(file => !toolingOnly.has(file));
}

export function contractSuitePlan({
  root,
  selectLane = () => selectRepository({ root }),
  splitCore = true,
} = {}) {
  let selection;
  try {
    selection = selectLane();
  } catch {
    selection = { lane: 'full', reason: 'selector-error' };
  }

  // Only an explicit product selection narrows the suite; anything else runs, and reports, full.
  const { lane, reason } =
    selection?.lane === 'product' || selection?.lane === 'full'
      ? selection
      : { lane: 'full', reason: 'unknown-lane' };
  const { shards } = contractTestPlan(root, { splitCore });
  const select = lane === 'product' ? productContractSelector(root) : files => files;
  return {
    lane,
    reason,
    shards: Object.fromEntries(
      Object.entries(shards).map(([name, files]) => [name, select(files)])
    ),
  };
}

export async function runContractSuite(selectLane = selectRepository) {
  const { lane, reason, shards } = contractSuitePlan({ selectLane });
  process.stdout.write(`contract lane: ${lane} (${reason})\n`);

  let total = 0;
  for (const [name, files] of Object.entries(shards)) {
    const count = files.length;
    total += count;
    process.stdout.write(`contract shard ${name}: ${count} selected file(s)\n`);
  }

  if (lane === 'full') return await runParallel();
  if (total === 0) {
    process.stderr.write('contract product lane selected no test files\n');
    return 1;
  }
  const chosen = new Set(Object.values(shards).flat());
  return await runParallel({ select: files => files.filter(file => chosen.has(file)) });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await runContractSuite();
}
