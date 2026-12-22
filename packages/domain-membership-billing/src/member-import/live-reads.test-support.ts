import { tenant } from './portal-unit.test-support';

// The assignment policy also shows assignments that ended, so every read of them must state the
// live predicate. Nothing here judges parts of a condition: a read passes only with the exact
// condition one of the live helpers writes, and only as an AND part of its whole ON or WHERE.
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
    .replace(/\s+/gu, ' ')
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

const RECEIPTS = '"membership_import_receipts"';
/** What starts a clause that holds a condition, and what ends one. */
const CONDITION = /\b(?:on|where)\b ?/giu;
const NEXT =
  /\b(?:left|right|full|inner|cross|join|where|group|having|window|order|limit|offset|fetch|for|union|intersect|except)\b/iu;
/** Words that can make one part of a condition optional or turn it round. */
const OPTIONAL = /\b(?:or|not|case|between)\b/iu;

/**
 * The condition from `start` to `end` is a plain AND part of its whole ON or WHERE, on both sides
 * up to the real end of that clause, and the statement of that clause reads the receipts itself.
 */
function required(text: string, start: number, end: number): boolean {
  const open = opening(text, start - 1);
  const close = closing(text, start);
  const group = outer(text.slice(open + 1, close));
  // Names and literals are no words of the statement.
  const words = group.replace(/"[^"]*"|'[^']*'/gu, name => '_'.repeat(name.length));
  const [from, to] = [start - open - 1, end - open - 1];
  const clause = [...words.slice(0, from).matchAll(CONDITION)].at(-1);
  const begin = clause ? clause.index + clause[0].length : 0;
  const next = words.slice(to).search(NEXT);
  const stop = next < 0 ? words.length : to + next;
  if (OPTIONAL.test(words.slice(begin, stop))) return false;
  if (!/^$| and $/iu.test(words.slice(begin, from))) return false;
  if (!/^ ?$|^ and /iu.test(words.slice(to, stop))) return false;
  if (!clause) return open >= 0 && next < 0 && required(text, open, close + 1);
  const source = group.slice(0, clause.index);
  if (/\b(?:right|full)\b/iu.test(words)) return false;
  // The ON of a left join limits only the table it joins; every other row stays.
  if (/^on/iu.test(clause[0]) && !/ inner join "\w+"(?: "\w+")? $/u.test(source))
    return source.endsWith(` left join ${RECEIPTS} `);
  return source.includes(` from ${RECEIPTS} `) || source.includes(` join ${RECEIPTS} `);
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
