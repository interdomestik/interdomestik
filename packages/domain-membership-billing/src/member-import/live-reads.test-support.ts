import { REVIEWED } from './live-reads.forms.test-support';
import { tenant } from './portal-unit.test-support';

// The assignment policy also shows assignments that ended, so every read of them must state the
// live predicate. Nothing here interprets SQL: a statement passes only when its complete text is a
// reviewed form. Any other text fails, whatever it means.
const spaced = (text: string) => text.replace(/[ \t\r\n\f\v]+/gu, ' ');

/** A form with its parameters numbered in the order of the text, as the driver numbers them. */
function numbered(form: string) {
  let index = 0;
  return spaced(form).replace(/\$([a-z]*)/gu, (_, name: string) => {
    index += 1;
    return `$${index}{${name}}`;
  });
}
export const FORMS: ReadonlySet<string> = new Set(REVIEWED.map(numbered));

/** The complete text; a parameter with the value of the tenant, actor or capacity says so. */
export function normal(text: string, params: readonly unknown[], actor: string, capacity: string) {
  const known = new Map<unknown, string>([
    [tenant, 'tenant'],
    [actor, 'actor'],
    [capacity, 'capacity'],
  ]);
  return spaced(text).replace(
    /\$(\d+)/gu,
    (_, index: string) => `$${index}{${known.get(params[Number(index) - 1]) ?? ''}}`
  );
}

/** The start of the assignments read when the statement is no reviewed form, or nothing. */
export function unlimitedReads(
  text: string,
  params: readonly unknown[],
  actor: string,
  capacity: string
) {
  const index = text.search(/membership_import_assignments/iu);
  if (index < 0 || FORMS.has(normal(text, params, actor, capacity))) return [];
  return [spaced(text.slice(index)).slice(0, 160)];
}
