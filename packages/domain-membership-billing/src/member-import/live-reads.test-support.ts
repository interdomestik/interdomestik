import { tenant } from './portal-unit.test-support';

// The assignment policy also shows assignments that ended, so every read of them must state the
// live predicate. Nothing here judges parts of a condition: a read passes only with the exact
// condition one of the live helpers writes, on a path that is AND up to its own ON or WHERE.
const TABLE = 'membership_import_assignments';
const LISTS = '"membership_import_lists"';
const DATES =
  '"revoked_at" is null and "valid_from" <= statement_timestamp() and "valid_until" > statement_timestamp()';
const OWN = '"staff_user_id" = :actor and "capacity" = :capacity';
const LIVE = `(${OWN} and ${DATES})`;
/** Every live assignment of the actor, or the one for an exact target. */
const DIRECT = [
  `("tenant_id" = :tenant and ${LIVE})`,
  `("tenant_id" = :tenant and ("legal_entity_id" = $ and ${OWN} and "source_key" is not distinct from $::text and "sponsor_id" is not distinct from $::text and ${DATES}))`,
];
/** The live assignment of a receipt, inside the statement that reads the receipt. */
const NESTED = `("tenant_id" = :tenant and (${LIVE} and "legal_entity_id" = ${LISTS}."legal_entity_id" and ("source_key" = ${LISTS}."source_key" or "sponsor_id" = ${LISTS}."sponsor_id")))`;
const OF_RECEIPT = /"membership_import_receipts"\."assignment_id" in \(select "id"$/u;

/** Parameters by meaning, own columns without their table: what is left of the name is a read. */
function normal(text: string, params: readonly unknown[], actor: string, capacity: string) {
  const known = new Map<unknown, string>([
    [tenant, ':tenant'],
    [actor, ':actor'],
    [capacity, ':capacity'],
  ]);
  return text
    .replace(/\$(\d+)/gu, (_, index) => known.get(params[Number(index) - 1]) ?? '$')
    .replaceAll(`"${TABLE}".`, '');
}
/** The position of the bracket that closes the group open at `from`, or the end of the text. */
function closing(text: string, from: number) {
  let depth = 0;
  for (let i = from; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    if (text[i] === ')' && (depth -= 1) < 0) return i;
  }
  return text.length;
}
function opening(text: string, from: number) {
  let depth = 0;
  for (let i = from; i >= 0; i -= 1) {
    if (text[i] === ')') depth += 1;
    if (text[i] === '(' && (depth -= 1) < 0) return i;
  }
  return -1;
}
/** The text with the content of every bracket blanked, so positions stay the same. */
function outer(text: string) {
  let depth = 0;
  return [...text]
    .map(char => {
      if (char === ')') depth -= 1;
      const shown = depth === 0 ? char : '_';
      if (char === '(') depth += 1;
      return shown;
    })
    .join('');
}

/** The condition from `start` to `end` is a plain AND part of every group up to ON or WHERE. */
function required(text: string, start: number, end: number): boolean {
  const open = opening(text, start - 1);
  if (open < 0) return false;
  const close = closing(text, open + 1);
  if (/ or |\bnot\b|\bcase\b/u.test(outer(text.slice(open + 1, close)))) return false;
  const before = text.slice(open + 1, start);
  const after = text.slice(end, close);
  if (!/^$| and $/u.test(before) || !/^$|^ and /u.test(after)) return false;
  return / (?:on|where) $/u.test(text.slice(0, open)) || required(text, open, close + 1);
}

/** The table name at `index` is a read in one of the known forms. */
function exact(text: string, index: number) {
  const before = text.slice(0, index);
  if (!before.endsWith(' from "')) return false;
  const rest = text.slice(index + TABLE.length + 1, closing(text, index));
  const at = outer(rest).indexOf(' where ');
  if (at < 0) return false;
  const [joins, tail] = [rest.slice(0, at), rest.slice(at + ' where '.length)];
  // Other joins could return rows without an assignment.
  if (joins !== '' && !/^ (?:left|inner) join /u.test(joins)) return false;
  if (/ (?:right|full|cross) join /u.test(outer(joins))) return false;
  const select = before.slice(0, -' from "'.length);
  if (opening(select, select.length - 1) < 0)
    return DIRECT.some(
      shape =>
        tail.startsWith(shape) &&
        /^(?: order by [^()]+?)?(?: limit \$)?$/u.test(tail.slice(shape.length))
    );
  const nested = OF_RECEIPT.exec(select);
  if (!nested || joins !== '' || tail !== NESTED) return false;
  return required(text, nested.index, closing(text, index) + 1);
}
/** Every use of the assignments table that does not state exactly the live predicate. */
export function unlimitedReads(
  text: string,
  params: readonly unknown[],
  actor: string,
  capacity: string
) {
  const plain = normal(text, params, actor, capacity);
  return [...plain.matchAll(new RegExp(TABLE, 'giu'))]
    .filter(({ index }) => !exact(plain, index))
    .map(({ index }) => plain.slice(index, index + 160));
}
