import type { sendEmailOutcome } from '@interdomestik/domain-communications/email';
import type {
  VerifiedRecipient,
  VerifiedRecipientHandle,
} from '@interdomestik/domain-communications/recipient-locale';

export type ExpiryDeliveryKey = Readonly<{ tenantId: string; periodId: string }>;
/**
 * `token` is the lease capability. A store that keeps the capability unreadable (the renewal
 * notice table) reports `null` here; the worker never needs to read it, it only presents the
 * token it generated at claim time and the store compares it.
 */
export type ExpiryLease = Readonly<{ token: string | null; expiresAt: number }>;
export type ExpiryAuthorization = Readonly<{
  leaseToken: string | null;
  authorizedAt: number;
  transportDeadline: number;
}>;

export type ExpiryDeliveryState = Readonly<{
  state: 'queued' | 'claimed' | 'sent' | 'skipped' | 'failed';
  attempts: number;
  nextAttemptAt: number | null;
  terminalAt: number | null;
  lease: ExpiryLease | null;
  authorization: ExpiryAuthorization | null;
  code: string | null;
}>;

/**
 * The locked row. `clock` is the store's own clock at the locked read (epoch milliseconds): the
 * worker decides due, abandoned and expired from it, never from its process clock.
 */
export type ExpiryDeliveryRecord = ExpiryDeliveryKey &
  Readonly<{ reference: string; clock: number; metadata: ExpiryDeliveryState }>;

/** What a save needs besides the next state: the lease token the caller holds, and the send timing. */
export type ExpirySaveContext = Readonly<{
  leaseToken: string | null;
  timeoutMs: number;
  finishReserveMs: number;
}>;

/** The state as stored (authorization times are the store's) and the store clock at the write. */
export type ExpirySaved = Readonly<{ state: ExpiryDeliveryState; clock: number }>;

export type ClaimedExpiryDelivery = Readonly<{
  periodId: string;
  leaseToken: string;
  handle: VerifiedRecipientHandle;
}>;

export type ExpiryDeliveryOptions = Readonly<{
  transport: Parameters<typeof sendEmailOutcome>[0];
  timeoutMs: number;
  finishReserveMs: number;
  render: (
    periodId: string,
    recipient: VerifiedRecipient
  ) => Parameters<typeof sendEmailOutcome>[2];
  /** Receives the error behind `expiry_operational_failure` and `render_failed`; must not throw. */
  reportError?: (error: unknown) => void;
  /** Elapsed-time source in milliseconds; must never step backwards. Defaults to `performance.now`. */
  monotonic?: () => number;
}>;
