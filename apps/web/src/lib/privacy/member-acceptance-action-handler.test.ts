// @vitest-environment node
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateEntry } from './member-acceptance-entry-rules.test-support';
import { loadInventory, web } from './member-acceptance-inventory.test-support';
import {
  fixtureDirectory,
  fixtureReader,
  useFixtureDirectory,
  write,
} from './member-acceptance-reader-fixture.test-support';

useFixtureDirectory();

const actionFile = `${web}actions/fixture.ts`;
const readerPath = path.posix.relative(path.posix.dirname(actionFile), fixtureReader).slice(0, -3);
const wrapperImport = "import { defineAction } from '@/lib/safe-action';";
const guardImport =
  "import { requireAdmittedMember } from '@/lib/privacy/require-member-acceptance';";
const admit = 'const admission = await requireAdmittedMember();';
const refuse = 'if (!admission.ok) return admission.failure;';
const read = 'return getRequests(admission.authorized.authority, id);';
const signature = 'async handler({ id }: { id: string })';
const good = `
  ${wrapperImport}
  ${guardImport}
  export const readOwn = defineAction({
    name: 'fixture.readOwn',
    ${signature} { ${admit} ${refuse} ${read} },
  });`;

/** The good form with exactly one part exchanged. */
function changed(part: string, by: string) {
  expect(good.split(part)).toHaveLength(2);
  return good.replace(part, () => by);
}

/** The good form with its call enclosed in something, or made by another function. */
function enclosed(before: string, after: string, wrapper = 'defineAction') {
  return changed('= defineAction({', `= ${before}${wrapper}({`).replace(
    /\}\);\s*$/u,
    `})${after};`
  );
}

function check(source: string) {
  write(
    fixtureReader,
    'export function getRequests(authority: TenantAuthority, id: string) { return id; }'
  );
  const wrapper = 'export const defineAction = (definition: unknown) => definition;';
  write(`${web}lib/safe-action.ts`, wrapper);
  write(`${web}lib/other-action.ts`, wrapper);
  write(`${web}lib/barrel-action.ts`, "export { defineAction } from '@/lib/safe-action';");
  write(`${web}lib/other-guard.ts`, 'export const requireAdmittedMember = () => previousRequest;');
  write(actionFile, `'use server'; import { getRequests } from '${readerPath}'; ${source}`);
  const inventory = loadInventory(fixtureDirectory(), []);
  const units = inventory.units.filter(unit => unit.id === 'actions/fixture.ts#readOwn');
  expect(units).toHaveLength(1);
  validateEntry(inventory, units[0], { disposition: 'checked', via: 'requireAdmittedMember' });
}

describe('defineAction with an admitted handler', () => {
  it.each([
    ['a method', good],
    ['an arrow function', changed(`${signature} {`, 'handler: async ({ id }: Input) => {')],
    [
      'a function expression',
      changed(`${signature} {`, 'handler: async function ({ id }: Input) {'),
    ],
    ['a refusal in a block', changed(refuse, 'if (!admission.ok) { return admission.failure; }')],
    [
      'a destructured authority',
      changed(
        read,
        'const { authority } = admission.authorized; return getRequests(authority, id);'
      ),
    ],
  ])('accepts %s', (_label, source) => {
    expect(() => check(source)).not.toThrow();
  });

  it.each([
    ['work before the admission', changed(admit, `await work(id); ${admit}`)],
    ['a read before the admission', changed(admit, `await getRequests(previous, id); ${admit}`)],
    ['the refusal checked later', changed(refuse, `await work(id); ${refuse}`)],
    ['a refusal that is ignored', changed(refuse, '')],
    [
      'a refusal that is only logged',
      changed(refuse, 'if (!admission.ok) console.log(admission);'),
    ],
    [
      'a refusal that works first',
      changed(refuse, 'if (!admission.ok) { await work(id); return admission.failure; }'),
    ],
    ['a refusal that returns work', changed(refuse, 'if (!admission.ok) return work(id);')],
    ['a check of the opposite', changed(refuse, 'if (admission.ok) return admission.failure;')],
    ['a narrower check', changed(refuse, 'if (!admission.ok && id) return admission.failure;')],
    ['the check of another value', changed(refuse, 'if (!other.ok) return admission.failure;')],
    ['an admission that is not awaited', changed('await requireAdmitted', 'requireAdmitted')],
    ['an admission that can be replaced', changed('const admission', 'let admission')],
    [
      'the session of the wrapper',
      changed(signature, 'async handler({ id }: { id: string }, ctx: Context)'),
    ],
    [
      'the session of the wrapper by a rest parameter',
      changed(signature, 'async handler(...[{ id }, ctx]: [{ id: string }, Context])'),
    ],
    ['an input in an array', changed(signature, 'async handler([id]: [string])')],
    [
      'an input with a default',
      changed(signature, 'async handler({ id }: { id: string } = previousRequest)'),
    ],
    [
      'a default inside the input',
      changed(signature, 'async handler({ id = previousRequest.id }: Input)'),
    ],
    ['the rest of the input', changed(signature, 'async handler({ id, ...rest }: Input)')],
    ['the input as a whole', changed(signature, 'async handler(input: Input)')],
    ['the session of the wrapper by arguments', changed(read, `work(arguments[1]); ${read}`)],
    ['a second handler', changed("name: 'fixture.readOwn',", 'handler: work,')],
    ['a spread definition', changed("name: 'fixture.readOwn',", '...definition,')],
    ['a computed property', changed("name: 'fixture.readOwn',", '[name]: work,')],
    ['a quoted property', changed("name: 'fixture.readOwn',", "'handler': work,")],
    ['a handler from a getter', changed(signature, 'get handler()')],
    [
      'a handler given by reference',
      `${wrapperImport} ${guardImport}
       async function handler({ id }: { id: string }) { ${admit} ${refuse} ${read} }
       export const readOwn = defineAction({ name: 'fixture.readOwn', handler });`,
    ],
    [
      'a wrapped handler',
      changed(
        `${signature} { ${admit} ${refuse} ${read} }`,
        `handler: wrap(async ({ id }: Input) => { ${admit} ${refuse} ${read} })`
      ),
    ],
    ['a wrapped action', changed('= defineAction({', '= wrap(defineAction)({')],
    ...[
      ['parentheses', '(', ')'],
      ['satisfies', '', ' satisfies Action'],
      ['as', '', ' as Action'],
      ['a comma', '(work(), ', ')'],
      ['a conditional', 'flag ? work : ', ''],
      ['another call', 'wrap(', ')'],
    ].flatMap(([label, before, after]) => [
      [`the action in ${label}`, enclosed(before, after)],
      [`another wrapper in ${label}`, enclosed(before, after, 'buildOther')],
    ]),
    [
      'a second declaration beside it',
      changed('export const readOwn', 'export const other = work, readOwn'),
    ],
    [
      'an admission of the same name',
      changed(guardImport, "import { requireAdmittedMember } from '@/lib/other-guard';"),
    ],
    [
      'the wrapper through another module',
      changed(wrapperImport, "import { defineAction } from '@/lib/barrel-action';"),
    ],
    [
      'a wrapper of the same name',
      changed(wrapperImport, "import { defineAction } from '@/lib/other-action';"),
    ],
    [
      'an aliased wrapper of another module',
      changed(wrapperImport, "import { other as defineAction } from '@/lib/other-action';"),
    ],
    ['a local wrapper', changed(wrapperImport, 'const defineAction = (value: unknown) => value;')],
  ])('refuses %s', (_label, source) => {
    expect(() => check(source)).toThrow('inline handler that begins with its admission');
  });

  it.each([
    ['another authority', changed(read, 'return getRequests(previousRequest, id);')],
    [
      'another authority beside the admitted one',
      changed(read, `await getRequests(previousRequest, id); ${read}`),
    ],
  ])('refuses a read with %s', (_label, source) => {
    expect(() => check(source)).toThrow('lacks same-request admitted authority');
  });

  it.each([
    ['a callback of the handler', changed(read, `return work(async () => { ${read} });`)],
    [
      'another part of the definition',
      changed(
        "name: 'fixture.readOwn',",
        `input: work(async () => { ${admit} ${refuse} ${read} }),`
      ),
    ],
  ])('refuses a read in %s', (_label, source) => {
    expect(() => check(source)).toThrow('callback containing a reader call');
  });
});
