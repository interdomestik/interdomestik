import type { Failed, FailureCode, Viewed } from './member-import-answers';
import type { Held, Sealed } from './member-import-sealed';
import type { mergeStatuses, Statuses } from './member-import-status';
import type { FocusRequest } from './use-member-import-focus';

// The state that both import screens share, and what each screen adds to it. Types only; the two
// rules that every answer passes are in `member-import-rules`.

/** What differs between the two screens. */
export type Parts = Readonly<{
  /** Which pages of the lists are read. */
  pages: unknown;
  lists: object;
  answer: Told;
  /** The screen's own cards. None of them shows an owed write. */
  flow: Readonly<{ at: string }>;
  /** The screen's own requests. None of them writes. */
  request: Readonly<{ kind: string }>;
  /** The person's own selection, which a collapse keeps. Never the content of an answer. */
  own: unknown;
  /** A write as it was sent. */
  original: unknown;
  /** What the lists can say of a write, unsealed. */
  about: unknown;
  /** The original request as its own check or renewal returned it. */
  shown: unknown;
  /** Why a renewal was not given. */
  why: unknown;
  /** What a first write returns to when it is refused for certain. */
  first: unknown;
  note: string;
  focus: string;
}>;

export type Told = Readonly<{ status: string; code?: FailureCode; viewer?: string | null }>;
export type Listed<Lists> = Failed | (Viewed & Readonly<{ status: 'listed'; lists: Lists }>);
export type Permit = Readonly<{ token: string; expiresAt: number }>;

/** Rule (b): a write that was sent and that nobody has confirmed. Its content is sealed. */
export type Owed<P extends Parts> = Readonly<{
  sent: Sealed<P['original']>;
  about: P['about'];
  /** The last request that sent it. Its answer may come after a collapse. */
  write: number;
  /** What follows is of this epoch and of no list answer: a check or renewal of its own said it. */
  shown: P['shown'] | null;
  proof: Permit | null;
  why: P['why'] | null;
  /** Its outcome was checked in this epoch, after the last dispatch. Only then it is renewed. */
  checked: boolean;
  note: P['note'] | null;
}>;

/** `after`: how many list answers had come when it was sent. See `listNo`. */
type Sent = Readonly<{ id: number; after: number }>;
export type Recovery<P extends Parts> =
  | Readonly<{
      kind: 'write';
      sent: Sealed<P['original']>;
      proof: string;
      /** Null for a repeated write: no refusal of it says that nothing was recorded. */
      first: P['first'] | null;
    }>
  | Readonly<{ kind: 'outcome' | 'renew'; sent: Sealed<P['original']> }>;

export type Core<P extends Parts> = Readonly<{
  /**
   * Rises with every collapse: after focus or resume, a page change, a definite refusal and another
   * viewer. Only answers to requests of this epoch are shown.
   */
  epochNo: number;
  /** The viewer tag. Only a list answer sets it; `kept` and `owed` belong to it. */
  viewer: string | null;
  /** Set by a collapse, until the lists of the new epoch answer. */
  kept: P['own'] | null;
  owed: Owed<P> | null;
  /**
   * Rule (a) for answers on their way: rises with every list answer. A request that a list answer
   * has overtaken brings no permission and no content any more, whatever it asked for.
   */
  listNo: number;
  scope: Readonly<{
    read: 'loading' | 'ready' | 'refreshing' | 'failed' | 'refused';
    pages: P['pages'];
    lists: P['lists'] | null;
  }>;
  statuses: Statuses;
  flow: P['flow'];
  /** The one read and the one request whose answers count. The hook sends them. */
  reading: Readonly<{ id: number; pages: P['pages']; retried: boolean }> | null;
  request: (Sent & (P['request'] | Recovery<P>)) | null;
  sequence: number;
  /** Rises when the user's own action needs a new focus target. */
  focus: FocusRequest<P['focus'] | 'card' | 'retry'>;
  /** Rises when the session changed, so the shell is read again too. */
  sessions: number;
}>;

/** What a new screen starts from. */
export type Start<P extends Parts> = Readonly<{
  /** It replaced the screen of another session. */
  changed: boolean;
  /** What an earlier screen of this tab owes. */
  held: Held<P['original'], P['about']> | null;
}>;

export type Screen<P extends Parts> = Readonly<{
  first: P['pages'];
  /** The screen without a card, beside the lists that stay on it while they are read again. */
  blank: (note: P['note'] | null, lists: P['lists'] | null) => P['flow'];
  notes: Readonly<
    Record<
      'sessionChanged' | 'answerRefused' | 'openDropped' | 'renewalEnded' | 'resultCleared',
      P['note']
    >
  >;
  /** What a collapse keeps of the card, and the note for what it ended. */
  keep: (state: Core<P>) => Readonly<{ own: P['own'] | null; note: P['note'] | null }>;
}>;

export type Reads<P extends Parts> = Readonly<{
  facts: (lists: P['lists']) => Parameters<typeof mergeStatuses>[1];
  assigned: (lists: P['lists']) => boolean;
  /** Rule (a): the card that these lists allow again, from the card and the kept selection. */
  allow: (state: Core<P>, kept: P['own'] | null) => Core<P>;
  /** The card of the terminal state of an owed write, if these lists show it. */
  settled: (state: Core<P>, owed: Owed<P>) => P['flow'] | null;
}>;

export type Answers<P extends Parts> = Readonly<{
  facts: (answer: P['answer']) => Parameters<typeof mergeStatuses>[1];
  /** The card of an answer that says what became of a write, else null. */
  result: (state: Core<P>, answer: P['answer'], owed: Owed<P>) => Core<P> | null;
  /** What a renewal says of the original request. */
  renewed: (answer: P['answer']) => Pick<Owed<P>, 'shown' | 'proof'> | null;
  why?: (answer: P['answer']) => P['why'] | null;
  /** A first write that was refused for certain: nothing was recorded. */
  unsent: (state: Core<P>, first: P['first'], code: FailureCode) => Core<P>;
  /** The answer to one of the screen's own requests. */
  own: (state: Core<P>, request: Sent & P['request']) => Core<P>;
  /** One of the screen's own requests that a list answer has overtaken: its answer is not used. */
  overtaken: (state: Core<P>, request: Sent & P['request']) => Core<P>;
}>;
