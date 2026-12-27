import { FEEDBACK_MERGE_MISMATCH, FEEDBACK_MOVED } from './pr-feedback-snapshot.mjs';

export const INCOMPLETE_SELECTION =
  'refresh run selection incomplete; native source refresh required';
export const UNCHANGED = 'feedback unchanged';
export const NOT_ADMITTED = 'feedback changed, rerun not admitted';

// Feedback that was not read is never "no open feedback": it says why.
export const unread = reason => ({ skipped: { feedback: 'not-read', reason } });

// Our own fixed messages: they name the cause and carry nothing from the remote side.
const KNOWN_FAILURES = new Set([
  INCOMPLETE_SELECTION,
  FEEDBACK_MERGE_MISMATCH,
  FEEDBACK_MOVED,
  'feedback pagination incomplete',
]);

export function refreshFailure(client, error) {
  // Classify failures without exposing remote error bodies.
  if (client.budget?.reason) return { status: 'deferred-budget', reason: client.budget.reason };
  return {
    status: 'refresh-failed',
    reason: KNOWN_FAILURES.has(error.message) ? error.message : 'inspection or dispatch failed',
  };
}

/**
 * What the run did not judge, from its report lines. Only a line that says the feedback was read
 * counts as judged. A budget line stands for every pull request not reached.
 */
export function feedbackSummary(items) {
  const read = item => item.feedback === 'read';
  const notRead = items.filter(item => !read(item));
  return {
    judged: items.filter(read).length,
    unread: items.some(item => item.scope === 'inventory')
      ? 'all'
      : notRead.reduce((sum, item) => sum + (item.remainingPairs ?? 1), 0),
    notRead,
    notRerun: items.filter(item => item.reason === NOT_ADMITTED),
  };
}

const line = item =>
  item.number
    ? `- #${item.number}: ${item.reason}`
    : `- ${item.remainingPairs ?? 'all'} pull requests not reached: ${item.reason}`;

export function summaryText({ judged, unread, notRead, notRerun }) {
  return [
    '## PR feedback refresh',
    '',
    `Judged: ${judged}. Not judged: ${unread}. Not judged does not mean no open feedback.`,
    ...notRead.map(line),
    ...(notRerun.length ? ['', 'Changed, not rerun (check by hand):', ...notRerun.map(line)] : []),
    '',
  ].join('\n');
}
