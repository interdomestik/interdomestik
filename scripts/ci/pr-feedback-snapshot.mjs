import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { GitHubClient, isDirectInvocation } from './pr-delivery-api.mjs';
import { collectFeedback, pendingReviewers } from './pr-delivery-feedback.mjs';
import { eligiblePull } from './pr-feedback-refresh.mjs';

const feedbackAuthors = new Set(
  JSON.parse(fs.readFileSync(new URL('./pr-delivery-contract.json', import.meta.url), 'utf8'))
    .feedbackAuthors
);

function issueAuthorIdentities(comments) {
  // Most issue comments affect the gate only through bot identity. Dependabot's
  // exact lifecycle classification also depends on actor metadata and body; bind
  // those inputs so edits cannot retain a stale successful feedback snapshot.
  // Trusted human dispositions are already represented by disposedReviewIds.
  return [
    ...new Set(
      comments.flatMap(({ id, author, authorId, authorType, body, createdAt }) => {
        const normalized = author.replace(/\[bot\]$/u, '').toLowerCase();
        if (normalized === 'dependabot')
          return [{ id, author, authorId, authorType, body, createdAt }];
        return feedbackAuthors.has(normalized) ||
          author.endsWith('[bot]') ||
          normalized === 'copilot'
          ? [normalized]
          : [];
      })
    ),
  ];
}

// Feedback collections are sets: API ordering alone must not schedule another run.
function canonical(value) {
  if (Array.isArray(value))
    return value.map(canonical).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort((a, b) => {
          if (a < b) return -1;
          return a > b ? 1 : 0;
        })
        .map(key => [key, canonical(value[key])])
    );
  return value;
}

export const FEEDBACK_MOVED = 'feedback source identity changed';
export const FEEDBACK_MERGE_MISMATCH = 'feedback merge identity mismatch';

async function requireMergeOf(client, sha, head, base) {
  const merge = await client.request(`repos/${client.repository}/git/commits/${sha}`);
  const [first, second, ...more] = (merge.parents ?? []).map(parent => parent.sha);
  if (more.length || second !== head || !first || (base && first !== base))
    throw new Error(FEEDBACK_MERGE_MISMATCH);
}

// The identity is the tested merge of `expected`. A pull request behind main keeps its base and head,
// while GitHub rebuilds its current merge on a newer main: that one must still merge this same head,
// and it must not move while the feedback is read.
// One key once. A list that names an item twice was read while it changed: it is refused as moved
// and no entry of it is picked, also when the two entries look the same.
function requireOnce(keys) {
  const known = keys.filter(key => key !== undefined && key !== null);
  if (new Set(known).size !== known.length) throw new Error(FEEDBACK_MOVED);
}

export async function pagesOnce(client, endpoint, key) {
  const result = await client.pages(endpoint, key);
  requireOnce((result.values ?? []).map(item => item?.id));
  return result;
}

// The same rule for every list of one feedback read. A review thread comes without an id in this
// query, so the addresses of its comments are its key, across all pages.
function readingOnce(client) {
  const comments = [];
  return {
    repository: client.repository,
    request: (...args) => client.request(...args),
    pages: (endpoint, key) => pagesOnce(client, endpoint, key),
    async graphql(query, variables) {
      const data = await client.graphql(query, variables);
      const threads = data.repository.pullRequest.reviewThreads.nodes;
      comments.push(...threads.flatMap(thread => thread.comments.nodes.map(item => item.url)));
      requireOnce(comments);
      return data;
    },
  };
}

// `current` is the merge the caller saw on the pull request: the capture verifies that one, not another.
export async function captureFeedback(client, number, expected, current) {
  const endpoint = `repos/${client.repository}/pulls/${number}`;
  const { base, head, testedMerge } = expected;
  const requireSource = pull => {
    if (
      !eligiblePull(pull) ||
      pull.number !== number ||
      pull.base.sha !== base ||
      pull.head.sha !== head
    )
      throw new Error(FEEDBACK_MOVED);
  };
  const pull = await client.request(endpoint);
  requireSource(pull);
  if (current !== undefined && pull.merge_commit_sha !== current) throw new Error(FEEDBACK_MOVED);
  await requireMergeOf(client, testedMerge, head, base);
  if (pull.merge_commit_sha !== testedMerge)
    await requireMergeOf(client, pull.merge_commit_sha, head);
  const feedback = await collectFeedback(readingOnce(client), pull);
  if (Object.values(feedback.pagination).some(value => value !== true))
    throw new Error('feedback pagination incomplete');
  const finalPull = await client.request(endpoint);
  requireSource(finalPull);
  if (finalPull.merge_commit_sha !== pull.merge_commit_sha) throw new Error(FEEDBACK_MOVED);
  feedback.pendingReviewers = [
    ...new Set([...feedback.pendingReviewers, ...pendingReviewers(finalPull)]),
  ];
  feedback.issueComments = issueAuthorIdentities(feedback.issueComments);
  const bound = { number, base, head, testedMerge };
  const digest = createHash('sha256')
    .update(JSON.stringify(canonical({ ...bound, feedback })))
    .digest('hex');
  return { ...bound, digest };
}

export async function recordFeedbackMarker(client, number, expected, publish) {
  const { base, head, testedMerge } = expected;
  const identity = { base, head, testedMerge };
  if (
    client.repository !== 'interdomestik/interdomestik' ||
    !Number.isSafeInteger(number) ||
    number < 1 ||
    !Object.values(identity).every(sha => typeof sha === 'string' && /^[a-f0-9]{40}$/u.test(sha))
  )
    throw new Error('feedback marker identity invalid');
  let digest = 'unavailable';
  try {
    ({ digest } = await captureFeedback(client, number, identity));
  } finally {
    // Missing feedback is explicit, never a fabricated digest or successful capture.
    publish(`feedback-snapshot:v1:${number}:${base}:${head}:${testedMerge}:${digest}`);
  }
}

async function main() {
  const { GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token, GITHUB_OUTPUT: output } = process.env;
  const number = Number(process.env.PR_NUMBER);
  if (
    repository !== 'interdomestik/interdomestik' ||
    !Number.isSafeInteger(number) ||
    number < 1 ||
    !token ||
    !output
  ) {
    throw new Error('feedback capture runtime mismatch');
  }
  await recordFeedbackMarker(
    new GitHubClient(repository, token),
    number,
    {
      base: process.env.EXPECTED_BASE_SHA,
      head: process.env.EXPECTED_HEAD_SHA,
      testedMerge: process.env.EXPECTED_TESTED_MERGE_SHA,
    },
    marker => fs.appendFileSync(output, `marker=${marker}\n`)
  );
}

if (isDirectInvocation(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(`feedback snapshot failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
