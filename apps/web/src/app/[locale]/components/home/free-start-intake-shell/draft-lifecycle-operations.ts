import { getFreeStartDraftAccount } from '@/actions/free-start-drafts';
import type { DraftQueueContext } from './account-draft-write-queue';
import { restoreDraftAdmission, revokeDraftAdmission } from './draft-lifecycle-admission';
import { releaseOwnedDraftPreparation } from './draft-lifecycle-continuation';
import type { DraftEditor, DraftEditorView } from './draft-lifecycle-editor';
import { draftFailureState, receiptMatches, type DraftSaveState } from './types';

export type DraftOperation = Readonly<{ id: number; generation: number }>;
type AccountReceipt = Awaited<ReturnType<typeof getFreeStartDraftAccount>>;

/** Rendered state: a live manager hold masks the raw state without discarding it. */
export const shownState = (view: DraftEditorView): DraftSaveState =>
  view.managerBusy ? 'loading' : view.state;

/** Shows a controlled failure; a required (OTP) intent also rejects for its caller. */
export function failDraft(editor: DraftEditor, code: string, required = false): false {
  editor.patch({ state: draftFailureState(code) });
  if (required) throw new Error('secure_save_intent_failed');
  return false;
}

/**
 * Deliberate-intent ownership for account draft commands. Each deliberate command begins a newer
 * operation that logically supersedes older ones, so a stale discovery or read never acts after a
 * newer resume, reset, removal, opening or owner generation. Only the newest live manager
 * operation holds the shared busy display, and it can release only its own hold. Grants no
 * access: every server call still resolves the authoritative session, owner and tenant.
 */
export class DraftOperations {
  private epoch = 0;
  private holder: DraftOperation | null = null;

  constructor(
    private readonly editor: DraftEditor,
    private readonly reading: () => boolean
  ) {}

  begin(hold = false): DraftOperation {
    releaseOwnedDraftPreparation(this.editor);
    const previous = this.holder;
    const op: DraftOperation = { id: ++this.epoch, generation: this.editor.generation };
    this.release(previous);
    if (hold) {
      this.holder = op;
      this.editor.patch({ managerBusy: true });
    }
    return op;
  }

  async hold<T>(work: (op: DraftOperation) => Promise<T>): Promise<T> {
    const op = this.begin(true);
    try {
      return await work(op);
    } finally {
      this.release(op);
    }
  }

  live(op: DraftOperation): boolean {
    const { editor } = this;
    return !editor.disposed && op.id === this.epoch && op.generation === editor.generation;
  }

  async verify(
    proof: DraftQueueContext | undefined,
    ownsIntent: (() => boolean) | undefined,
    dispatch: (op: DraftOperation) => Promise<void>
  ): Promise<void> {
    const { editor } = this;
    const original = this.begin();
    let op = original;
    const ownerMatches = () =>
      proof !== undefined &&
      ownsIntent?.() === true &&
      editor.owns(editor.token()) &&
      receiptMatches(editor.current().account?.expectedContext, proof) &&
      receiptMatches(editor.account?.expectedContext, proof);
    const canRebind =
      proof !== undefined &&
      ownsIntent?.() === true &&
      editor.view.intent === 'save' &&
      editor.account === null &&
      editor.current().account === null &&
      editor.owns(editor.token());
    const onStale = canRebind
      ? (receipt: AccountReceipt) => {
          const nextGeneration = original.generation + 1;
          if (
            this.epoch !== original.id ||
            editor.generation !== nextGeneration ||
            editor.lastOwnerTurnGeneration !== nextGeneration ||
            !ownerMatches() ||
            !receipt.ok ||
            !receipt.emailVerified ||
            !receiptMatches(receipt.expectedContext, proof)
          )
            return false;
          op = this.begin();
          return this.discover(op, true, { expected: proof, current: ownerMatches });
        }
      : undefined;
    if (
      (await this.discover(original, true, { onStale })) !== true ||
      !this.live(op) ||
      (op !== original && !ownerMatches())
    )
      throw new Error('secure_save_intent_failed');
    await dispatch(op);
  }

  /** Only a current receipt can be admitted, including a fresh read after a matching OTP turn. */
  async discover(
    op: DraftOperation,
    required = false,
    options?: {
      expected?: DraftQueueContext;
      current?: () => boolean;
      onStale?: (receipt: AccountReceipt) => false | Promise<boolean | 'unverified'>;
    }
  ): Promise<boolean | 'unverified'> {
    const { editor } = this;
    const token = editor.token();
    const current = () => editor.owns(token) && this.live(op) && (options?.current?.() ?? true);
    try {
      const result = await getFreeStartDraftAccount();
      if (!current()) return options?.onStale?.(result) ?? false;
      if (result.ok && options?.expected) {
        if (!receiptMatches(result.expectedContext, options.expected))
          return failDraft(editor, 'unavailableAccountContext', required);
        if (!result.emailVerified) return failDraft(editor, 'authRequired', required);
      }
      return await this.admit(op, result, required, options?.current);
    } catch (error) {
      if (error instanceof Error && error.message === 'secure_save_intent_failed') throw error;
      if (!current()) return false;
      return failDraft(editor, 'error', required);
    }
  }

  /** A live account receipt: refusal, unverified access or fresh retained-source admission. */
  private async admit(
    op: DraftOperation,
    result: AccountReceipt,
    required: boolean,
    current?: () => boolean
  ): Promise<boolean | 'unverified'> {
    const { editor } = this;
    if (!result.ok) return this.refuse(result.code, required);
    if (!editor.acceptAccount(result))
      return failDraft(editor, 'unavailableAccountContext', required);
    if (!result.emailVerified)
      return required ? failDraft(editor, 'authRequired', true) : 'unverified';
    const admitted = editor.token();
    return await restoreDraftAdmission(
      editor,
      () => editor.owns(admitted) && this.live(op) && (current?.() ?? true)
    );
  }

  /** Signed out revokes admission presentation; a required intent also rejects. */
  private refuse(code: string, required: boolean): false {
    if (code !== 'authRequired') return failDraft(this.editor, code, required);
    revokeDraftAdmission(this.editor);
    if (required) return failDraft(this.editor, code, true);
    return false;
  }

  /** A live direct list, Resume or Delete receipt; signed out also revokes cached admission. */
  failReceipt(code: string): false {
    if (code === 'authRequired') revokeDraftAdmission(this.editor);
    return failDraft(this.editor, code);
  }

  /** True while a live manager operation other than `except` owns the busy display. */
  held(except?: DraftOperation): boolean {
    const holder = this.holder;
    return holder !== null && holder !== except && this.live(holder);
  }

  mark(): number {
    return this.epoch;
  }

  /** No deliberate operation began since `mark` and none still holds busy. */
  quiet(mark: number): boolean {
    return mark === this.epoch && !this.held();
  }

  /**
   * Leaves loading once no read is pending and no live manager holds busy. A released hold was
   * the newest deliberate operation, so it may settle before a pending prop-identity sync.
   */
  settle(released = false): void {
    const { editor } = this;
    if (this.reading() || this.held() || editor.view.state !== 'loading') return;
    if (released || editor.owns(editor.token())) editor.patch({ state: editor.editedState() });
  }

  release(op: DraftOperation | null): void {
    if (op === null || this.holder !== op) return;
    this.holder = null;
    if (this.editor.view.managerBusy) this.editor.patch({ managerBusy: false });
    this.settle(true);
  }

  dispose(): void {
    this.epoch++;
    this.holder = null;
  }
}
