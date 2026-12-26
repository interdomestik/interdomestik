export const UNCHANGED = 'feedback unchanged';
export const NOT_ADMITTED = 'feedback changed, rerun not admitted';
const UNREAD_STATES = new Set(['refresh-failed', 'deferred-budget']);

/** What the run did not judge, from its report lines: unread feedback and changes left alone. */
export function feedbackSummary(items) {
  const notRead = items.filter(
    item => item.feedback === 'not-read' || UNREAD_STATES.has(item.status)
  );
  const notRerun = items.filter(item => item.reason === NOT_ADMITTED);
  return { judged: items.length - notRead.length, notRead, notRerun };
}

const line = item =>
  item.number
    ? `- #${item.number}: ${item.reason}`
    : `- ${item.remainingPairs ?? 'all'} pull requests not reached: ${item.reason}`;

export function summaryText({ judged, notRead, notRerun }) {
  return [
    '## PR feedback refresh',
    '',
    `Judged: ${judged}. Not read: ${notRead.length}. Not read does not mean no open feedback.`,
    ...notRead.map(line),
    ...(notRerun.length ? ['', 'Changed, not rerun (check by hand):', ...notRerun.map(line)] : []),
    '',
  ].join('\n');
}
