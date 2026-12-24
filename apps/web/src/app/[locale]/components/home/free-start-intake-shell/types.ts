import type {
  FreeStartCategoryId as CategoryId,
  FreeStartIssueId as IssueId,
  FreeStartOutcomeId as OutcomeId,
} from '@/lib/free-start-contract';
import type { getSupportContacts } from '@/lib/support-contacts';
import type { DraftQueueContext } from './account-draft-write-queue';

export type FreeStartIntakeShellProps = Readonly<{
  continueHref: string;
  draftAccount?: DraftAccount | null;
  initialCategory?: CategoryId;
  locale: string;
  neutralOtpHost?: string | null;
  neutralOtpTenantId?: string | null;
  /**
   * Binds the identity a customer just verified to this intake, before any save is requested.
   *
   * Returning `false` refuses the verified intent: the identity belongs to a retired intake or to
   * someone other than the owner already settled here. This is local UI ownership only and never
   * grants server access.
   */
  onVerifiedOwner?: (userId: string) => boolean;
  /** The office a call link names: the admitted country where the host alone cannot say it. */
  contactTenantId?: string | null;
  tenantId?: string | null;
}>;

/**
 * One deliberate public situation selection. The sequence lets the organizer consume each
 * activation exactly once, separately from recovery or session rerenders.
 */
export type PublicCategoryIntent = Readonly<{ category: CategoryId; sequence: number }>;

export type FreeStartOrganizerProps = FreeStartIntakeShellProps &
  Readonly<{
    categoryIntent?: PublicCategoryIntent | null;
    /** Shows the organizer before a situation is chosen, for a visitor without the public choices. */
    startOpen?: boolean;
  }>;

export type StepId = 'category' | 'details' | 'preview' | 'complete';
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type ContinueRouteKey = 'help' | 'login' | 'membership' | 'member' | 'portal';
export type EvidenceItemId = 'first' | 'second' | 'third';

export type DraftState = {
  issueType: IssueId | '';
  incidentDate: string;
  counterparty: string;
  desiredOutcome: OutcomeId | '';
  summary: string;
};

export type SavedDraft = DraftState & {
  category: 'vehicle' | 'property';
  clientRequestId: string;
  createdAt: string;
  id: string;
  resumeStep: 'category' | 'details' | 'preview';
  updatedAt: string;
  version: number;
};

export type DraftSaveState =
  | 'idle'
  | 'saving'
  | 'saved'
  | 'dirty'
  | 'loading'
  | 'conflict'
  | 'limit'
  | 'invalid'
  | 'unsupported'
  | 'accountContext'
  | 'closed'
  | 'error'
  | 'deleted';

// prettier-ignore
type SecureSaveManageCopy = Record<'delete' | 'emptyBody' | 'emptyHeading' | 'heading' | 'inProgress' | 'loadMore' | 'loading' | 'open' | 'ready' | 'resume', string>;
// prettier-ignore
type SecureSaveOtpCopy = Record<'body' | 'changeEmail' | 'codeLabel' | 'emailLabel' | 'heading' | 'send' | 'sending' | 'sent' | 'verify' | 'verifying', string> & { errors: Record<string, string> };

export type SecureSaveCopy = {
  body: string;
  continuation: Record<'body' | 'label' | 'loading' | 'failed' | 'retry' | 'back', string>;
  delete: { body: string; cancel: string; confirm: string; heading: string };
  eyebrow: string;
  heading: string;
  manage: SecureSaveManageCopy;
  otp: SecureSaveOtpCopy;
  privacy: string;
  save: string;
  saveChanges: string;
  startAnother: string;
  status: Partial<Record<DraftSaveState, string>>;
};

export function parseSecureSaveCopy(value: unknown): SecureSaveCopy {
  return JSON.parse(String(value)) as SecureSaveCopy;
}

export type SecureSaveReviewCopy = Record<'accountContext' | 'invalid' | 'unsupported', string>;

export function parseSecureSaveReviewCopy(value: unknown): SecureSaveReviewCopy {
  return JSON.parse(String(value)) as SecureSaveReviewCopy;
}

export type DraftAccount = Readonly<{ emailVerified: boolean; expectedContext: DraftQueueContext }>;
export type DraftEditorArgs = Readonly<{
  account?: DraftAccount | null;
  category: CategoryId | null;
  draft: DraftState;
  step: StepId;
  onReset: () => void;
  onResume: (draft: SavedDraft) => void;
}>;
export type DraftEditorView = {
  active: SavedDraft | null;
  items: SavedDraft[];
  nextCursor: { id: string; updatedAt: string } | null;
  intent: 'save' | 'manage' | null;
  state: DraftSaveState;
  verified: boolean;
  readAdmitted: boolean;
  identityKey: number;
  managerBusy: boolean;
};
export type DraftEditorToken = { generation: number; owner: string; fingerprint: string };
/** One accepted ordinary reset; only its own restoration lease may name the facts it admits. */
export type DraftResetBarrier = {
  readonly generation: number;
  readonly owner: string;
  restored: string | null;
};

export function resolveDraftOwner(
  previous: DraftQueueContext | null,
  user: { id?: string; tenantId?: string | null } | undefined,
  isPending: boolean,
  error: unknown,
  isRefetching = false
): DraftQueueContext | null {
  // Better Auth can retain the cached user on a refusal or a failed refetch.
  const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
  if (status === 401 || status === 403) return null;
  if (!user?.id || !user.tenantId) return isPending ? previous : null;
  if (isPending || isRefetching || error != null) return previous;
  return { ownerUserId: user.id, tenantId: user.tenantId };
}

export const accountKey = (account: DraftAccount | null | undefined) =>
  account
    ? JSON.stringify([account.expectedContext.ownerUserId, account.expectedContext.tenantId])
    : '';
export const hasDraftFacts = (draft: DraftState) =>
  Object.values(draft).some(value => value.trim() !== '');
export function receiptMatches(value: unknown, expected: DraftQueueContext): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const receipt = value as Record<string, unknown>;
  return (
    Object.keys(receipt).length === 2 &&
    receipt.ownerUserId === expected.ownerUserId &&
    receipt.tenantId === expected.tenantId
  );
}

export type DraftField = keyof DraftState;
export type FreeStartCopy = (key: string, values?: Record<string, string | number>) => string;
export type SupportContacts = ReturnType<typeof getSupportContacts>;
export type SetDraftField = <K extends DraftField>(field: K, value: DraftState[K]) => void;

// prettier-ignore
export const draftFingerprint = (category: CategoryId | null, draft: DraftState, step: StepId) => JSON.stringify([category, draft.counterparty, draft.desiredOutcome, draft.incidentDate, draft.issueType, step === 'complete' ? 'preview' : step, draft.summary]);

export function createUuidV4(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const value = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

export function draftFailureState(code: string): DraftSaveState {
  if (code === 'CLOSED') {
    return 'closed';
  }
  if (code === 'invalid') return 'invalid';
  if (code === 'unavailableAccountContext') return 'accountContext';
  if (code === 'limitReached') return 'limit';
  return 'error';
}

export function draftFingerprintState(
  hasActive: boolean,
  saved: string | null,
  current: string
): DraftSaveState {
  if (!hasActive || !saved) return 'idle';
  return saved === current ? 'saved' : 'dirty';
}

export function resolveEditedDraftState(
  state: DraftSaveState,
  eligible: boolean,
  fingerprintState: DraftSaveState
): DraftSaveState {
  if (state === 'invalid' || (state === 'unsupported' && eligible)) return fingerprintState;
  if (fingerprintState === 'idle' || !['saved', 'dirty', 'deleted'].includes(state)) return state;
  return fingerprintState;
}

export async function runDraftTask<T>(
  lock: { current: boolean },
  task: () => Promise<T>,
  rejected?: () => T
): Promise<T | undefined> {
  if (lock.current) return undefined;
  lock.current = true;
  try {
    return await task();
  } catch (error) {
    if (error instanceof Error && error.message === 'secure_save_intent_failed') throw error;
    return rejected?.();
  } finally {
    lock.current = false;
  }
}

export function withoutDraft(items: SavedDraft[], id: string): SavedDraft[] {
  return items.filter(item => item.id !== id);
}

export type { CategoryId, IssueId, OutcomeId };
