import type { sponsorMailOutbox } from '@interdomestik/database';
import type { ProvenNotAccepted } from '@interdomestik/domain-communications/types';
import type { MailSkipReason } from './mail-checks';

type DeclaredMailRow = typeof sponsorMailOutbox.$inferSelect;
export type SponsorMailState = DeclaredMailRow['state'] | 'dispatching' | 'unconfirmed';
export type MailRow = Omit<DeclaredMailRow, 'state'> & { state: SponsorMailState };
export type MailLease = { id: string; leaseUntil: string };
export type MailPhase = 'claimed' | 'dispatching';
export type MailFinish =
  | { state: 'sent' | 'unconfirmed' }
  | { state: 'skipped'; reason: MailSkipReason }
  | { state: 'error'; code: ProvenNotAccepted; retryable: boolean };

// Migration 0135 extends the existing text column; these bindings are for table operations.
const bindSponsorMailState = (state: SponsorMailState) => state as DeclaredMailRow['state'];
export const sqlSponsorMailState = {
  unconfirmed: bindSponsorMailState('unconfirmed'),
  dispatching: bindSponsorMailState('dispatching'),
} as const;
export const heldSponsorMailStates = [
  sqlSponsorMailState.unconfirmed,
  sqlSponsorMailState.dispatching,
] as const;
