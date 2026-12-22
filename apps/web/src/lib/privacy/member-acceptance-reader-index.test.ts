// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { member, web } from './member-acceptance-inventory.test-support';
import { verifyInformationRequestCallSites } from './member-acceptance-page-readers.test-support';
import { createSourceProgram } from './member-acceptance-program.test-support';
import { named } from './member-acceptance-reader-cases.test-support';
import {
  checkPage,
  fixture,
  fixtureDirectory,
  useFixtureDirectory,
  write,
} from './member-acceptance-reader-fixture.test-support';
import { indexNames } from './member-acceptance-reader-index.test-support';

useFixtureDirectory();

describe('reader caller name index', () => {
  // Callers are looked up by name, so every syntax that renames a function must stay followed.
  const read =
    'function load(session, authority) { return getInformationRequests(session, authority); }';
  const barrel = `import { getInformationRequests } from "READER"; export ${read}`;
  const local = `import { getInformationRequests } from "READER"; ${read}`;
  it.each([
    ['a renamed import', barrel, 'import { load as other } from "./barrel";', 'other', ''],
    ['a renamed re-export', barrel, 'import { other } from "./renamed";', 'other', 'load as other'],
    [
      'a renamed namespace member',
      barrel,
      'import * as ns from "./renamed";',
      'ns.other',
      'load as other',
    ],
    [
      'a default function export',
      `import { getInformationRequests } from "READER"; export default ${read}`,
      'import other from "./barrel";',
      'other',
      '',
    ],
    [
      'a default export assignment',
      `${local} export default load;`,
      'import other from "./barrel";',
      'other',
      '',
    ],
    [
      'a default export specifier',
      `${local} export { load as default };`,
      'import other from "./barrel";',
      'other',
      '',
    ],
    [
      'a quoted re-export name',
      barrel,
      "import { 'other' as renamed } from './renamed';",
      'renamed',
      "load as 'other'",
    ],
  ])(
    'refuses an indirect use of a reader caller through %s',
    (_label, code, imports, use, names) => {
      const inventory = fixture(
        code,
        imports,
        `return [${use}];`,
        names && `export { ${names} } from "./barrel";`
      );
      expect(() => verifyInformationRequestCallSites(inventory)).toThrow(
        'indirect use of a function containing a reader call'
      );
    }
  );

  it('refuses an indirect use of a reader caller declared with a Unicode escape', () => {
    const inventory = fixture(
      '',
      named,
      String.raw`const l\u006fad = () => getInformationRequests(session, authority); return [load];`
    );
    expect(() => verifyInformationRequestCallSites(inventory)).toThrow(
      'indirect use of a function containing a reader call'
    );
  });

  it.each(['alias.js', 'alias.ts'])('refuses a reader caller taken by a string key in %s', file => {
    write(web + member + file, "import * as ns from './barrel'; export const all = [ns['load']];");
    const inventory = fixture(barrel, '', 'return null;');
    expect(() => verifyInformationRequestCallSites(inventory)).toThrow(
      'indirect use of a function containing a reader call'
    );
  });

  it('accepts a reader declared with a Unicode escape under its own name', () => {
    const declared = String.raw`getInformationReque\u0073ts`;
    const call = 'return getInformationRequests(session, authority);';
    const inventory = fixture('', named, call, undefined, declared);
    expect(() => verifyInformationRequestCallSites(inventory)).not.toThrow();
    expect(() => checkPage(inventory)).not.toThrow();
  });

  it('asks the checker about every name of a file the index cannot read', () => {
    const files = ['barrel.ts', 'computed.ts', 'script.js', 'plain.ts'].map(f => web + member + f);
    write(files[0], 'export default function load() {}');
    write(files[1], 'const { [key]: other } = holder; other;');
    write(files[2], "export { default } from './barrel'; exports.value = fromScript;");
    write(files[3], 'const value = plain; value;');
    const index = indexNames(createSourceProgram(fixtureDirectory(), files), files);
    const unread = index.unread.map(node => node.getText());
    expect(unread).toEqual(expect.arrayContaining(['other', 'holder', 'fromScript']));
    expect(unread).not.toContain('plain');
    // The exported names of an unread file are followed into the files that import them.
    expect(index.renames.get('load')).toContain('default');
  });
});
