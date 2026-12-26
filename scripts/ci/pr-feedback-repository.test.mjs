import assert from 'node:assert/strict';
import test from 'node:test';
import * as controller from './pr-feedback-controller.mjs';
import {
  controllerFixture,
  repository,
  base,
  head,
  merge,
} from './pr-feedback-refresh-fixtures.mjs';
import { captureFeedback, recordFeedbackMarker } from './pr-feedback-snapshot.mjs';

test('quota-deferred PRs rotate without more network calls', async () => {
  const visited = [];
  for (const now of [0, 300000, 600000, 900000]) {
    const f = repositoryFixture([
      { nodes: [{ number: 17 }, { number: 18 }], pageInfo: { hasNextPage: false } },
    ]);
    f.client.budget = { reason: '' };
    const request = f.client.request;
    f.client.request = endpoint => {
      if (endpoint.includes('/pulls/')) f.client.budget.reason = 'shared-quota';
      return request(endpoint);
    };
    const result = await controller.refreshRepository(f.client, { now, report: f.report });
    assert.equal(result.failed, 0);
    assert.equal(result.deferred, 1);
    assert.equal(f.requests.filter(path => path.includes('/pulls/')).length, 1);
    assert.equal(f.reports.at(-1).status, 'deferred-budget');
    assert.equal(f.reports.at(-1).remainingPairs, 1);
    visited.push([f.reports[0].number, f.reports[0].workflow]);
  }
  assert.equal(new Set(visited.map(item => JSON.stringify(item))).size, 2);
});

test('an interrupted quota-bound inspection cannot claim no-refresh or hide deferral', async () => {
  const f = repositoryFixture([{ nodes: [{ number: 17 }], pageInfo: { hasNextPage: false } }]);
  f.client.budget = { reason: '' };
  const request = f.client.request;
  f.client.request = endpoint => {
    if (endpoint.includes('/pulls/')) {
      f.client.budget.reason = 'request-budget';
      throw new Error('feedback budget deferred');
    }
    return request(endpoint);
  };
  const result = await controller.refreshRepository(f.client, { now: 0, report: f.report });
  assert.equal(result.failed, 0);
  assert.equal(result.deferred, 1);
  assert.ok(f.reports.every(item => item.status === 'deferred-budget'));
});

function repositoryFixture(pages) {
  const requests = [];
  const reports = [];
  let index = 0;
  const client = {
    repository,
    async graphql(query, variables) {
      assert.match(query, /after:\$cursor/u);
      assert.equal(variables.cursor, index ? `page-${index}` : null);
      return { repository: { pullRequests: pages[index++] } };
    },
    async request(endpoint) {
      requests.push(endpoint);
      if (endpoint.includes('/actions/workflows/')) return { id: 20 };
      return { state: 'closed' };
    },
  };
  return { client, requests, reports, report: item => reports.push(item) };
}

test('repository refresh paginates more than twenty open PRs before any write', async () => {
  const f = repositoryFixture([
    {
      nodes: Array.from({ length: 20 }, (_, i) => ({ number: i + 1 })),
      pageInfo: { hasNextPage: true, endCursor: 'page-1' },
    },
    { nodes: [{ number: 21 }], pageInfo: { hasNextPage: false } },
  ]);
  const result = await controller.refreshRepository(f.client, {
    now: 0,
    apply: true,
    report: f.report,
  });
  assert.equal(result.failed, 0);
  assert.equal(f.reports.length, 21);
  assert.equal(f.requests.filter(path => path.endsWith('/pulls/21')).length, 1);
});

for (const malformed of [
  'missing-cursor',
  'repeated-cursor',
  'invalid-number',
  'duplicate-number',
  'bound',
]) {
  test(`repository inventory refuses ${malformed} before inspecting or writing PRs`, async () => {
    const pages = Array.from({ length: 100 }, (_, i) => ({
      nodes: [{ number: i + 1 }],
      pageInfo: { hasNextPage: true, endCursor: `page-${i + 1}` },
    }));
    if (malformed === 'missing-cursor') delete pages[0].pageInfo.endCursor;
    if (malformed === 'repeated-cursor') pages[1].pageInfo.endCursor = 'page-1';
    if (malformed === 'invalid-number') pages[0].nodes[0].number = '17';
    if (malformed === 'duplicate-number') pages[1].nodes[0].number = 1;
    const f = repositoryFixture(pages);
    await assert.rejects(controller.refreshRepository(f.client, { apply: true }), /inventory/u);
    assert.deepEqual(f.requests, []);
  });
}

test('one PR failure does not starve the next PR and diagnostics never echo API content', async () => {
  const f = repositoryFixture([
    { nodes: [{ number: 17 }, { number: 18 }], pageInfo: { hasNextPage: false } },
  ]);
  const request = f.client.request;
  f.client.request = endpoint => {
    if (endpoint.endsWith('/pulls/17')) throw new Error('secret API response\n::error::injected');
    return request(endpoint);
  };
  const result = await controller.refreshRepository(f.client, {
    now: 0,
    apply: true,
    report: f.report,
  });
  assert.equal(result.failed, 1);
  assert.equal(f.reports.length, 2);
  assert.deepEqual(
    f.reports.map(item => item.status),
    ['refresh-failed', 'no-refresh']
  );
  assert.doesNotMatch(JSON.stringify(f.reports), /secret|injected/u);
});

test('authoritative workflow metadata failure is explicit', async () => {
  const f = repositoryFixture([{ nodes: [{ number: 17 }], pageInfo: { hasNextPage: false } }]);
  const request = f.client.request;
  f.client.request = endpoint => {
    if (endpoint.endsWith('/pr-delivery-gate.yml')) throw new Error('API unavailable');
    return request(endpoint);
  };
  assert.equal(
    (await controller.refreshRepository(f.client, { now: 0, report: f.report })).failed,
    1
  );
  assert.deepEqual(
    f.reports.map(item => item.status),
    ['refresh-failed']
  );
});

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
  assert.match(text, /Not read: 3\. Not read does not mean no open feedback/u);
  assert.match(text, /- #17: gate run was not started by a person/u);
  assert.match(text, /- #18: inspection or dispatch failed/u);
  assert.match(text, /- 3 pull requests not reached: request-budget/u);
  assert.match(text, /not rerun \(check by hand\):\n- #20/u);
  assert.doesNotMatch(text, /#19/u);
});
