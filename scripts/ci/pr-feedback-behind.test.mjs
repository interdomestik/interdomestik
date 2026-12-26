import assert from 'node:assert/strict';
import test from 'node:test';
import * as controller from './pr-feedback-controller.mjs';
import { controllerFixture, base, head, merge } from './pr-feedback-refresh-fixtures.mjs';
import { captureFeedback, recordFeedbackMarker } from './pr-feedback-snapshot.mjs';

const rebuilt = '4'.repeat(40);
const newMain = '5'.repeat(40);

// Main moved: the pull request keeps base and head, GitHub rebuilt its merge on the newer main.
function behindMain(parents = [newMain, head]) {
  const f = controllerFixture();
  f.evidence.pull.merge_commit_sha = rebuilt;
  const request = f.client.request;
  f.client.request = async endpoint =>
    endpoint.endsWith(`/git/commits/${rebuilt}`)
      ? { parents: parents.map(sha => ({ sha })) }
      : request(endpoint);
  const run = (options = {}) =>
    controller.refreshOne(f.client, 17, f.evidence.workflow, {
      now: f.evidence.now,
      apply: true,
      ...options,
    });
  const marker = f.evidence.jobs[0].steps[1];
  const record = digest => {
    marker.name = `feedback-snapshot:v1:17:${base}:${head}:${merge}:${digest}`;
  };
  return { ...f, run, record };
}

test('a pull request behind main has changed feedback refreshed on its tested merge', async () => {
  const f = behindMain();
  assert.equal((await f.run()).status, 'refresh-requested');
  assert.equal(f.writes.length, 1);
});

test('a pull request behind main with unchanged feedback is read, not rerun', async () => {
  const f = behindMain();
  const expected = { base, head, testedMerge: merge };
  const captured = await captureFeedback(f.client, 17, expected);
  assert.equal(captured.testedMerge, merge);
  const markers = [];
  await recordFeedbackMarker(f.client, 17, expected, value => markers.push(value));
  assert.ok(markers[0].endsWith(`:${merge}:${captured.digest}`), 'the rerun records it too');
  f.record(captured.digest);
  assert.deepEqual(await f.run(), {
    status: 'no-refresh',
    feedback: 'read',
    reason: 'feedback unchanged',
  });
  assert.deepEqual(f.writes, []);
});

test('a current merge of another head fails that pull request closed', async () => {
  for (const parents of [[newMain, 'f'.repeat(40)], [head], [newMain, head, base]]) {
    const f = behindMain(parents);
    await assert.rejects(f.run(), /merge identity mismatch/u);
    assert.deepEqual(f.writes, []);
  }
});

// Counts the reads and gives each list read of the runs the next attempt number.
function observe(f, { merges = [], attempts = [] }) {
  const seen = { pulls: 0, lists: 0 };
  const { request, pages } = f.client;
  f.client.request = async endpoint => {
    if (endpoint.endsWith('/pulls/17')) {
      seen.pulls++;
      f.evidence.pull.merge_commit_sha = merges.shift() ?? merge;
    }
    return request(endpoint);
  };
  f.client.pages = async (endpoint, key) => {
    if (key === 'workflow_runs') {
      seen.lists++;
      const attempt = attempts.shift() ?? 1;
      f.evidence.run.run_attempt = attempt;
      f.evidence.jobs[0].run_attempt = attempt;
    }
    return pages(endpoint, key);
  };
  return seen;
}

test('a moved first read is not read: no second inspection, no dispatch', async () => {
  const f = behindMain();
  const seen = observe(f, { merges: [merge, merge, rebuilt, rebuilt], attempts: [2] });
  assert.deepEqual(await f.run(), {
    status: 'no-refresh',
    feedback: 'not-read',
    reason: 'changed during the run, nothing dispatched',
  });
  assert.deepEqual(seen, { pulls: 3, lists: 1 });
  assert.deepEqual(f.writes, []);
});

test('a run list that shows a newer attempt than its detail dispatches nothing', async () => {
  const f = behindMain();
  const pages = f.client.pages;
  f.client.pages = async (endpoint, key) => {
    const result = await pages(endpoint, key);
    if (key === 'workflow_runs') result.values[0].run_attempt = 2;
    return result;
  };
  assert.equal((await f.run()).feedback, 'not-read');
  assert.deepEqual(f.writes, []);
});

// Pull request 16 beside the healthy 17: its run list and run detail disagree, or a read fails.
async function repositoryRun(failure) {
  const f = behindMain();
  const other = 'e'.repeat(40);
  const moving = { ...f.evidence.pull, number: 16, head: { ...f.evidence.pull.head, sha: other } };
  const { request, pages, graphql } = f.client;
  f.client.request = async endpoint => {
    if (endpoint.endsWith('/pr-delivery-gate.yml')) return structuredClone(f.evidence.workflow);
    if (endpoint.endsWith('/pulls/16')) {
      if (failure) throw new Error(failure);
      return moving;
    }
    if (endpoint.endsWith('/actions/runs/300'))
      return { id: 300, status: 'completed', run_attempt: 1 };
    return request(endpoint);
  };
  f.client.pages = async (endpoint, key) =>
    endpoint.endsWith(`head_sha=${other}`)
      ? { values: [{ id: 300, status: 'completed', run_attempt: 2 }], complete: true }
      : pages(endpoint, key);
  f.client.graphql = async (query, variables) =>
    query.includes('pullRequests(')
      ? {
          repository: {
            pullRequests: {
              nodes: [{ number: 16 }, { number: 17 }],
              pageInfo: { hasNextPage: false },
            },
          },
        }
      : graphql(query, variables);
  const items = [];
  const result = await controller.refreshRepository(f.client, {
    now: f.evidence.now,
    apply: true,
    report: item => items.push(item),
  });
  const status = number => items.find(item => item.number === number).status;
  return { ...f, items, result, status };
}

test('a moved pull request is named, the next one is refreshed and the job stays green', async () => {
  const { feedbackSummary, summaryText } = await import('./pr-feedback-report.mjs');
  const f = await repositoryRun();
  assert.equal(f.status(17), 'refresh-requested');
  assert.equal(f.result.failed, 0);
  assert.equal(f.writes.length, 1);
  const text = summaryText(feedbackSummary(f.items));
  assert.match(text, /Judged: 1\. Not judged: 1\./u);
  assert.match(text, /- #16: changed during the run/u);
});

test('a merge mismatch or an HTTP error still fails the job', async () => {
  for (const failure of ['feedback merge identity mismatch', 'GitHub API returned 500']) {
    const f = await repositoryRun(failure);
    assert.equal(f.status(16), 'refresh-failed');
    assert.equal(f.result.failed, 1);
    assert.equal(f.status(17), 'refresh-requested');
  }
});

test('main moving between the two inspections dispatches nothing', async () => {
  const f = behindMain();
  const request = f.client.request;
  let reads = 0;
  f.client.request = async endpoint => {
    if (endpoint.endsWith('/pulls/17') && ++reads === 4) f.evidence.pull.merge_commit_sha = merge;
    return request(endpoint);
  };
  assert.equal((await f.run()).status, 'selection-changed');
  assert.deepEqual(f.writes, []);
});

test('an unread gate run behind main is recovered once, then says to update the branch', async () => {
  const f = behindMain();
  f.record('unavailable');
  assert.equal((await f.run()).status, 'refresh-requested');
  f.evidence.run.run_attempt = 2;
  f.evidence.jobs[0].run_attempt = 2;
  const result = await f.run();
  assert.equal(result.feedback, 'not-read');
  assert.match(result.reason, /update the branch/u);
  assert.equal(f.writes.length, 1);
});

test('the summary names every pull request whose feedback was not read', async () => {
  const { feedbackSummary, summaryText } = await import('./pr-feedback-report.mjs');
  const f = behindMain();
  f.evidence.run.actor.type = 'Bot';
  const skipped = await f.run();
  assert.equal(skipped.status, 'no-refresh');
  const summary = feedbackSummary([
    { number: 17, ...skipped },
    { number: 18, status: 'refresh-failed', reason: 'inspection or dispatch failed' },
    { number: 19, status: 'no-refresh', feedback: 'read', reason: 'feedback unchanged' },
    {
      number: 20,
      status: 'no-refresh',
      feedback: 'read',
      reason: 'feedback changed, rerun not admitted',
    },
    { status: 'deferred-budget', reason: 'request-budget', remainingPairs: 3 },
  ]);
  assert.equal(summary.judged, 2);
  const text = summaryText(summary);
  assert.match(text, /Not judged: 5\. Not judged does not mean no open feedback/u);
  assert.match(text, /- #17: gate run was not started by a person/u);
  assert.match(text, /- #18: inspection or dispatch failed/u);
  assert.match(text, /- 3 pull requests not reached: request-budget/u);
  assert.match(text, /not rerun \(check by hand\):\n- #20/u);
  assert.doesNotMatch(text, /#19/u);
});

test('a dispatch needs the capture to have verified the merge the inspection saw', async () => {
  const wrong = '6'.repeat(40);
  const f = behindMain();
  const request = f.client.request;
  const reads = [wrong, merge, merge, wrong, merge, merge, wrong];
  f.client.request = async endpoint => {
    if (endpoint.endsWith(`/git/commits/${wrong}`))
      return { parents: [{ sha: newMain }, { sha: 'f'.repeat(40) }] };
    if (endpoint.endsWith('/pulls/17')) f.evidence.pull.merge_commit_sha = reads.shift() ?? wrong;
    return request(endpoint);
  };
  assert.equal((await f.run()).feedback, 'not-read');
  assert.deepEqual(f.writes, []);
});

test('a head that moves before the second inspection is reported as not judged', async () => {
  const { feedbackSummary, summaryText } = await import('./pr-feedback-report.mjs');
  const f = behindMain();
  const request = f.client.request;
  let reads = 0;
  f.client.request = async endpoint => {
    if (endpoint.endsWith('/pulls/17') && ++reads === 4) f.evidence.pull.head.sha = 'f'.repeat(40);
    return request(endpoint);
  };
  const result = await f.run();
  assert.equal(result.status, 'selection-changed');
  assert.equal(result.feedback, 'not-read');
  assert.match(summaryText(feedbackSummary([{ number: 17, ...result }])), /Not judged: 1\./u);
  assert.deepEqual(f.writes, []);
});

test('the summary counts pull requests, not report lines', async () => {
  const { feedbackSummary } = await import('./pr-feedback-report.mjs');
  const skipped = { number: 17, status: 'no-refresh', feedback: 'not-read', reason: 'x' };
  const deferred = { status: 'deferred-budget', reason: 'shared-quota', remainingPairs: 3 };
  assert.equal(feedbackSummary([skipped, deferred]).unread, 4);
  const inventory = { status: 'deferred-budget', reason: 'shared-quota', scope: 'inventory' };
  assert.equal(feedbackSummary([inventory]).unread, 'all');
});

test('the read before the dispatch is made once and keeps a newer attempt', async () => {
  const f = behindMain();
  observe(f, { merges: [merge, merge, merge, rebuilt], attempts: [1, 2] });
  const result = await f.run();
  assert.equal(result.status, 'selection-changed');
  assert.equal(result.feedback, 'not-read');
  assert.deepEqual(f.writes, []);
});

test('a lost permission is never reported as judged', async () => {
  const { feedbackSummary, summaryText } = await import('./pr-feedback-report.mjs');
  for (const from of [1, 4]) {
    const f = behindMain();
    const request = f.client.request;
    let reads = 0;
    f.client.request = async endpoint => {
      if (endpoint.endsWith('/pulls/17') && ++reads === from)
        f.evidence.permission.permission = 'read';
      return request(endpoint);
    };
    const result = await f.run();
    assert.equal(result.feedback, 'not-read', `revoked at pull read ${from}`);
    const summary = summaryText(feedbackSummary([{ number: 17, ...result }]));
    assert.match(summary, /Judged: 0\. Not judged: 1\./u);
    assert.deepEqual(f.writes, []);
  }
});
