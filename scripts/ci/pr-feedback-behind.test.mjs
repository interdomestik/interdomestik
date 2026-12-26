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

test('a merge that moves during the read is read again, once', async () => {
  for (const moves of [1, 99]) {
    const f = behindMain();
    const pages = f.client.pages;
    let left = moves;
    f.client.pages = async (endpoint, key) => {
      if (endpoint.endsWith('/pulls/17/reviews') && left-- > 0)
        f.evidence.pull.merge_commit_sha =
          f.evidence.pull.merge_commit_sha === rebuilt ? merge : rebuilt;
      return pages(endpoint, key);
    };
    if (moves === 1) assert.equal((await f.run({ apply: false })).status, 'would-refresh');
    else await assert.rejects(f.run(), /source identity changed/u);
    assert.deepEqual(f.writes, []);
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
  await assert.rejects(f.run(), /identity/u);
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
  const request = f.client.request;
  const merges = [merge, merge, merge, rebuilt];
  const attempts = [1, 2];
  f.client.request = async endpoint => {
    if (endpoint.endsWith('/pulls/17')) f.evidence.pull.merge_commit_sha = merges.shift() ?? merge;
    if (endpoint.endsWith('/actions/runs/100')) {
      const attempt = attempts.shift() ?? 1;
      f.evidence.run.run_attempt = attempt;
      f.evidence.jobs[0].run_attempt = attempt;
    }
    return request(endpoint);
  };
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
