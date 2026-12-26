import assert from 'node:assert/strict';
import test from 'node:test';
import { refreshOne } from './pr-feedback-controller.mjs';
import { controllerFixture } from './pr-feedback-refresh-fixtures.mjs';

// The fixture would refresh pull request 17: its recorded feedback differs from what is read now.
async function refreshWith(change) {
  const f = controllerFixture();
  change(f);
  const result = await refreshOne(f.client, 17, f.evidence.workflow, {
    now: f.evidence.now,
    apply: true,
  });
  return { result, writes: f.writes };
}

const listed = (route, entries) => f => {
  const pages = f.client.pages;
  f.client.pages = async (endpoint, key) => {
    const result = await pages(endpoint, key);
    return route.test(endpoint) ? { ...result, values: entries(result.values) } : result;
  };
};

const entry = { id: 5, user: { login: 'human' }, body: 'one' };

test('the fixture refreshes when no list repeats an item', async () => {
  for (const route of [/\/reviews$/u, /\/issues\/17\/comments$/u, /\/pulls\/17\/comments$/u]) {
    const { result, writes } = await refreshWith(listed(route, () => [entry, { ...entry, id: 6 }]));
    assert.equal(result.status, 'refresh-requested');
    assert.equal(writes.length, 1);
  }
});

for (const [name, change] of [
  [
    'runs, a second attempt under one id',
    listed(/\/runs\?/u, ([run]) => [run, { ...run, run_attempt: 2, status: 'in_progress' }]),
  ],
  ['runs, the same entry twice', listed(/\/runs\?/u, ([run]) => [run, run])],
  ['jobs', listed(/\/jobs$/u, ([job]) => [job, job])],
  ['reviews', listed(/\/reviews$/u, () => [entry, { ...entry, body: 'two' }])],
  ['issue comments', listed(/\/issues\/17\/comments$/u, () => [entry, entry])],
  ['review comments', listed(/\/pulls\/17\/comments$/u, () => [entry, entry])],
  [
    'review threads',
    f => {
      const thread = isResolved => ({
        isResolved,
        comments: { nodes: [{ url: 'thread-1' }], pageInfo: { hasNextPage: false } },
      });
      f.client.graphql = async () => ({
        repository: {
          pullRequest: {
            reviewThreads: {
              nodes: [thread(true), thread(false)],
              pageInfo: { hasNextPage: false },
            },
          },
        },
      });
    },
  ],
]) {
  test(`a list that names one item twice is not judged: ${name}`, async () => {
    const { result, writes } = await refreshWith(change);
    assert.deepEqual(result, {
      status: 'no-refresh',
      feedback: 'not-read',
      reason: 'changed during the run, nothing dispatched',
    });
    assert.deepEqual(writes, []);
  });
}
