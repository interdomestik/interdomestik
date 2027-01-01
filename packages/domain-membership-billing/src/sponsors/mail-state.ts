import type { sponsorMailOutbox } from '@interdomestik/database';

type DeclaredMailRow = typeof sponsorMailOutbox.$inferSelect;
export type SponsorMailState = DeclaredMailRow['state'] | 'dispatching' | 'unconfirmed';
export type MailRow = Omit<DeclaredMailRow, 'state'> & { state: SponsorMailState };

// Migration 0135 extends the existing text column; these bindings are for table comparisons.
const bindSponsorMailState = (state: SponsorMailState) => state as DeclaredMailRow['state'];
export const sqlSponsorMailState = {
  unconfirmed: bindSponsorMailState('unconfirmed'),
  dispatching: bindSponsorMailState('dispatching'),
} as const;
