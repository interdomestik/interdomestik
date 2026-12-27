import type { MatrixStep } from './__tests__/recovery-matrix.test-support';

// Where a scheduled change commits: before a statement by its number in the request, or before a
// named statement of the attempt. A name is recognised while the request runs, so a change that
// takes the attempt on another way cannot move a later boundary to a different statement.
export type Boundary = Readonly<{ name: string; text: RegExp }>;
export type Place = number | Boundary;
export type Mark = readonly [Place, MatrixStep];
export const placeName = (place: Place) => (typeof place === 'number' ? String(place) : place.name);

/** The first statement of every principal transaction on PostgreSQL. */
const BEGIN = /^set local row_security = on$/u;
const OPERATION = / as operation_lock/u;
/** A command first reads its receipt under the operation lock. The second one is the attempt. */
const ATTEMPT = 2;

export const LOCK: Boundary = { name: 'lock', text: OPERATION };
export const RECEIPT: Boundary = {
  name: 'receipt',
  text: /^insert into "membership_import_receipts"/u,
};
export const CHECK: Boundary = { name: 'check', text: /^set constraints all immediate/u };
/** The lookup of a recorded upload, the last statement at which a submit may still find one. */
export const UPLOAD: Boundary = { name: 'upload', text: /^select "upload_key" .* order by /u };
export const TARGET: Boundary = { name: 'target', text: / for update$/u };
/** The statements of an attempt between which a replacement or a commit changes what it may do. */
export const COMMAND = {
  submit: [
    LOCK,
    UPLOAD,
    { name: 'list', text: /^insert into public.membership_import_lists/u },
    RECEIPT,
    CHECK,
  ],
  decide: [
    LOCK,
    TARGET,
    { name: 'decision', text: /^update "membership_import_lists"/u },
    RECEIPT,
    CHECK,
  ],
} satisfies Record<string, readonly Boundary[]>;

/** Follows the statements of one request and says which changes are due before each of them. */
export function follow(marks: readonly Mark[]) {
  const waiting = [...marks];
  /** The kinds of statement seen in the attempt, in order; each boundary is the first of its kind. */
  const attempt: string[] = [];
  const reached: string[] = [];
  let [statements, locks] = [0, 0];
  let inside = false;
  const at = (place: Place, text: string) =>
    typeof place === 'number'
      ? place === statements
      : inside &&
        place.text.test(text) &&
        attempt.filter(found => place.text.test(found)).length === 1;
  const begin = () => {
    inside = false;
  };
  return {
    /** A transaction begins, so an attempt before it is over. */
    begin,
    /** The statements at which a change was due, and those of the attempt so far. */
    reached,
    attempt,
    before(text: string): MatrixStep[] {
      if (BEGIN.test(text)) begin();
      statements += 1;
      if (OPERATION.test(text) && (locks += 1) === ATTEMPT) inside = true;
      if (inside) attempt.push(text);
      const due: MatrixStep[] = [];
      // The second change is only due once the first one happened.
      while (waiting.length > 0 && at(waiting[0][0], text)) {
        due.push(waiting.shift()![1]);
        reached.push(text);
      }
      return due;
    },
  };
}
