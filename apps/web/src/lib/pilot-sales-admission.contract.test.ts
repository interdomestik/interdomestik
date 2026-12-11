// @vitest-environment node
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  countExactPasses,
  countFailures,
  escapeRegExp,
  guardCall,
  guardDefinitions,
  isProductSourceFile,
  readSources,
  root,
  salePaths,
  unlistedSaleFiles,
  type SalePath,
  type VitestReport,
} from './pilot-sales-admission.test-support';

// WP-10 line 8: with `new sales` off, every sale path refuses on the server before its first
// effect. Each row names the real closed-switch case of that path. The cases are EXECUTED here, so
// a removed guard fails the case, and a removed or renamed case runs zero tests and fails. The
// table is then compared with an independent scan of the sources, so a new sale path cannot join
// the product without a row (or a reviewed exclusion).
const CHILD_DEADLINE_MS = 120_000;
const TAIL_CHARS = 600;

type Run = {
  code: number | null;
  timedOut: boolean;
  passedExact: number;
  failed: number;
  tail: string;
};

function tailOf(text: string): string {
  return text.slice(-TAIL_CHARS);
}

function runClosedCase(entry: SalePath): Promise<Run> {
  const { closedTest, closedDescribe, closedCase } = entry;
  const packageDirectory = closedTest.startsWith('apps/web/')
    ? 'apps/web'
    : closedTest.split('/').slice(0, 2).join('/');
  const directory = mkdtempSync(path.join(tmpdir(), 'sale-closed-'));
  const outputFile = path.join(directory, 'result.json');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    VITEST: undefined,
    VITEST_MODE: undefined,
    VITEST_POOL_ID: undefined,
    VITEST_WORKER_ID: undefined,
  };
  const expectedName = `${closedDescribe} ${closedCase}`;
  return new Promise(resolve => {
    const child = spawn(
      'pnpm',
      [
        'exec',
        'vitest',
        'run',
        path.relative(path.join(root, packageDirectory), path.join(root, closedTest)),
        '-t',
        escapeRegExp(closedCase),
        '--reporter=json',
        `--outputFile=${outputFile}`,
      ],
      {
        cwd: path.join(root, packageDirectory),
        env,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    let output = '';
    let timedOut = false;
    const keep = (chunk: Buffer) => {
      output = tailOf(output + chunk.toString());
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const deadline = setTimeout(() => {
      timedOut = true;
      // The group leader is the pnpm child; the negative pid ends its whole process tree.
      if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
    }, CHILD_DEADLINE_MS);
    child.on('close', code => {
      clearTimeout(deadline);
      let report: VitestReport = {};
      try {
        report = JSON.parse(readFileSync(outputFile, 'utf8'));
      } catch {
        report = {};
      }
      rmSync(directory, { recursive: true, force: true });
      resolve({
        code,
        timedOut,
        passedExact: countExactPasses(report, path.resolve(root, closedTest), expectedName),
        failed: countFailures(report),
        tail: output,
      });
    });
  });
}

async function drain(queue: SalePath[], done: Map<string, Run>): Promise<void> {
  const next = queue.shift();
  if (!next) return;
  done.set(next.name, await runClosedCase(next));
  return drain(queue, done);
}

describe('new sales admission per sale path', () => {
  it('lists every sale path of the independent inventory', () => {
    const sources = readSources();
    expect(salePaths).toHaveLength(12);
    expect(new Set(salePaths.map(entry => entry.module)).size).toBe(salePaths.length);
    for (const entry of salePaths) {
      expect(sources.has(entry.module), entry.module).toBe(true);
      for (const extra of entry.alsoCovers ?? []) expect(sources.has(extra), extra).toBe(true);
    }
    expect(unlistedSaleFiles(sources, salePaths)).toEqual([]);
    // Every listed module still asks its switch, or is the writer covered by a listed row.
    const guards = [...sources].filter(
      ([file, text]) => guardCall.test(text) && !guardDefinitions.has(file)
    );
    const guarded = new Set(guards.map(([file]) => file));
    expect(salePaths.map(entry => entry.module).filter(file => !guarded.has(file))).toEqual([]);
  });

  it('fails the inventory for a sale writer or switch caller that has no row', () => {
    const sources = new Map<string, string>([
      ['packages/example/src/new-sale.ts', 'await tx.insert(subscriptions).values(row);'],
      [
        'packages/example/src/new-rpc.ts',
        'tx.execute(sql`select public.membership_try_insert_individual_sale(${row})`);',
      ],
      ['packages/example/src/new-guarded.ts', 'await assertNewSalesOpen(tx, tenantId);'],
      ['packages/example/src/unrelated.ts', 'export const unrelated = 1;'],
      [
        'packages/domain-membership-billing/src/port/record-sale.ts',
        'membership_try_insert_individual_sale',
      ],
    ]);
    expect(unlistedSaleFiles(sources, salePaths)).toEqual([
      'packages/example/src/new-sale.ts',
      'packages/example/src/new-rpc.ts',
      'packages/example/src/new-guarded.ts',
    ]);
    expect(unlistedSaleFiles(sources, [])).toContain(
      'packages/domain-membership-billing/src/port/record-sale.ts'
    );
  });

  it('classifies product source files by the grouped file-name pattern', () => {
    const dir = '/repo/apps/web/src/lib/';
    expect(isProductSourceFile('pay.ts', `${dir}pay.ts`)).toBe(true);
    expect(isProductSourceFile('Page.tsx', `${dir}Page.tsx`)).toBe(true);
    expect(isProductSourceFile('pay.test.ts', `${dir}pay.test.ts`)).toBe(false);
    expect(isProductSourceFile('pay.test-support.ts', `${dir}pay.test-support.ts`)).toBe(false);
    expect(isProductSourceFile('pay.fixture.ts', `${dir}pay.fixture.ts`)).toBe(false);
    expect(isProductSourceFile('pay.d.ts', `${dir}pay.d.ts`)).toBe(false);
    expect(isProductSourceFile('pay.ts', `${dir}__tests__/pay.ts`)).toBe(false);
    expect(isProductSourceFile('pay.js', `${dir}pay.js`)).toBe(false);
  });

  it('counts an exact title only inside the report entry of the expected file', () => {
    const expectedFile = path.resolve(root, 'apps/web/src/example/verify-attempt.test.ts');
    const title = 'verifyCashAttemptCore approval returns CLOSED';
    const passed = { status: 'passed', fullName: title };
    const siblingOnly: VitestReport = {
      testResults: [
        { name: `${expectedFile}x`, assertionResults: [passed] },
        { name: path.resolve(root, 'elsewhere/other.test.ts'), assertionResults: [passed] },
      ],
    };
    expect(countExactPasses(siblingOnly, expectedFile, title)).toBe(0);
    const expectedFileRuns: VitestReport = {
      testResults: [
        ...(siblingOnly.testResults ?? []),
        { name: expectedFile, assertionResults: [passed, { ...passed, status: 'failed' }] },
      ],
    };
    expect(countExactPasses(expectedFileRuns, expectedFile, title)).toBe(1);
    expect(
      countExactPasses(
        {
          testResults: [
            { name: expectedFile, assertionResults: [{ ...passed, fullName: `${title} again` }] },
          ],
        },
        expectedFile,
        title
      )
    ).toBe(0);
  });

  it(
    'refuses each sale path while new sales are closed, by an executed closed-switch case',
    async () => {
      const done = new Map<string, Run>();
      const queue = [...salePaths];
      await Promise.all([drain(queue, done), drain(queue, done), drain(queue, done)]);
      for (const entry of salePaths) {
        const run = done.get(entry.name);
        const verdict = {
          row: entry.name,
          timedOut: run?.timedOut,
          failed: run?.failed,
          exactPassed: run?.passedExact,
          code: run?.code,
          tail: run?.passedExact === 1 && run.code === 0 && run.failed === 0 ? '' : run?.tail,
        };
        expect(verdict).toEqual({
          row: entry.name,
          timedOut: false,
          failed: 0,
          exactPassed: 1,
          code: 0,
          tail: '',
        });
      }
    },
    (CHILD_DEADLINE_MS + 30_000) * 4
  );
});
