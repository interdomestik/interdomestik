import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { z } from 'zod';
import { encode } from '../../../../scripts/ci/release-identity/entry.mjs';
import { byCodeUnit } from '../../../../scripts/ci/release-identity/errors.mjs';
import { actorNames, coverage, transfers } from './catalogue';
import { digest, hosted, id, requireProof, type Plan } from './hosted-origin';

export function selection(plan: Plan) {
  const names = [
    ...actorNames.map(actor => 'documents ' + actor),
    ...transfers.map(scenario => 'transfer ' + scenario),
  ];
  if (plan.office) names.push('closed office document');
  names.sort(byCodeUnit);
  return names;
}

const measurement = z.strictObject({
  run: z.uuid(),
  approval: digest,
  cases: z.array(z.string()),
  matrix: z.array(z.unknown()),
  published: z.record(z.enum(transfers), id),
});

export function complete(plan: Plan, approval: string, input: unknown) {
  const result = measurement.parse(input);
  requireProof(result.run === plan.run && result.approval === approval);
  requireProof(encode(result.matrix).equals(encode(coverage())));
  const required = selection(plan);
  requireProof(
    result.cases.length === required.length && required.every((name, i) => name === result.cases[i])
  );
  requireProof(new Set(Object.values(result.published)).size === transfers.length);
  return result;
}

// A list, grep, skip, retry, unexpected pass or partial run cannot issue a browser receipt.
// Never forward Playwright errors, captured steps, output streams or attachments.
export default class Outcomes implements Reporter {
  private readonly cases: string[] = [];
  private readonly published: Record<string, string> = {};
  private failed = false;

  printsToStdio() {
    return true;
  }
  onError() {
    this.failed = true;
  }
  onTestEnd(test: TestCase, result: TestResult) {
    if (result.status !== 'passed' || test.expectedStatus !== 'passed' || result.retry !== 0) {
      this.failed = true;
      return;
    }
    this.cases.push(test.title);
    const value = result.annotations.find(a => a.type === 'published')?.description;
    if (value) this.published[test.title.slice('transfer '.length)] = value;
  }

  async onEnd(result: FullResult) {
    try {
      requireProof(!this.failed && result.status === 'passed');
      const { plan } = hosted();
      const approval = process.env.PW_7B_APPROVAL_SHA256!;
      const cases = [...this.cases];
      cases.sort(byCodeUnit);
      const outcome = complete(plan, approval, {
        run: plan.run,
        approval,
        cases,
        matrix: coverage(),
        published: this.published,
      });
      await writeFile(
        join(process.env.PW_7B_RELEASE_DIR!, 'browser.json'),
        JSON.stringify(outcome),
        {
          flag: 'wx',
          mode: 0o600,
        }
      );
      console.log('Hosted document browser checks complete. Owner evidence pending.');
    } catch {
      console.error('Hosted document browser evidence incomplete');
      return { status: 'failed' as const };
    }
  }
}
