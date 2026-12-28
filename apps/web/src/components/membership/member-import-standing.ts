import type { Core, Parts } from './member-import-rules-types';
import type { Held } from './member-import-sealed';

/** The original write and its viewer, the only content that can outlive the screen. */
export function heldOf<Original, About>({
  viewer,
  owed,
}: Readonly<{
  viewer: string | null;
  owed: Omit<Held<Original, About>, 'viewer'> | null;
}>): Held<Original, About> | null {
  return viewer !== null && owed ? { viewer, sent: owed.sent, about: owed.about } : null;
}

// What an owed write means for the person, read from the state. `member-import-rules` alone writes
// that state.

/** While a write is owed its outcome, the person can only check it, renew it, repeat it or leave. */
const FREE = new Set([
  'listed',
  'answered',
  'interrupted',
  'resume',
  'retry',
  'page',
  'expired',
  'outcome',
  'renew',
  'reconfirm',
  'submit',
  'leave',
]);
export const permits = (state: Readonly<{ owed: unknown }>, event: Readonly<{ type: string }>) =>
  state.owed === null || FREE.has(event.type);

/** What the card shows before the screen's own cards: the state of the read, and an owed write. */
export function standingOf<P extends Parts>({ scope, owed, request }: Core<P>) {
  if (!scope.lists) {
    if (scope.read === 'refused') return 'refused';
    return scope.read === 'failed' ? 'error' : 'loading';
  }
  if (!owed) return null;
  if (request) return 'busy';
  return owed.proof ? 'reconfirm' : 'open';
}
