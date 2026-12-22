import ts from 'typescript';
import { sha256 } from './rules-digest.mjs';
import { moduleEdges } from './seed-tls-import-graph.mjs';

const src = 'packages/database/src/';
const test = 'packages/database/test/';
export const officeDriver = src + 'office-registration-connection.ts';
const driverPin = '5dca56cb24d7ce630c8a8c0c04587c0b8bf1631ee50ee5fa2ee96ef8bb63f613';
const evidence = new Map([
  [
    test + 'office-registration-boundaries.rls.test.ts',
    '98cc21a766459ef46c3aa170f9565476b20cde74f76e12a73c8dabc0116d90dc',
  ],
  [
    test + 'office-pool.fixture.ts',
    'ebd098b08c799e988fa0dee273e801604e9efb14ef03c80ec45cd411569a8d96',
  ],
]);

// Only these named edges may reach the driver.
const edges = new Map([
  [
    src + 'office-registration-command.ts',
    [
      'closeOfficeRegistrationPool',
      'officeRegistrationSqlState',
      'withOfficeRegistrationConnection',
    ],
  ],
  [
    test + 'office-pool.fixture.ts',
    [
      'officePostureProfile',
      'officePostureSql',
      'readOfficePosture',
      'withOfficeRegistrationConnection',
      'type OfficeCapability',
    ],
  ],
]);
const imports = new Set([1]);

function matchesImport(node, expected) {
  if (!expected || !ts.isImportDeclaration(node)) return false;
  const clause = node.importClause;
  const bindings = clause?.namedBindings;
  return (
    !clause?.name &&
    !clause?.isTypeOnly &&
    bindings &&
    ts.isNamedImports(bindings) &&
    bindings.elements.length === expected.length &&
    bindings.elements.every((item, i) => !item.propertyName && item.getText() === expected[i])
  );
}

function consumerProblem(sources, graph) {
  const pending = new Map(edges);
  for (const [file, text] of sources) {
    if (file === officeDriver) continue;
    // Resolve aliases as well as relative import, export, require and import()
    // edges. Do not rely on the pool selector's transitive closure.
    const possible = ts
      .preProcessFile(text, true, true)
      .importedFiles.some(item =>
        graph.resolveSpecifier(file, item.fileName).files.includes(officeDriver)
      );
    if (
      !possible &&
      !/office-registration-connection|officeClientsForTest|\\u00|\\x[46]/u.test(text)
    )
      continue;
    for (const [node, edge] of moduleEdges(graph, file)) {
      if (
        !edge.targets.includes(officeDriver) &&
        !edge.specifier?.includes('office-registration-connection')
      )
        continue;
      if (
        edge.targets.length !== 1 ||
        edge.targets[0] !== officeDriver ||
        !matchesImport(node, pending.get(file))
      )
        return file;
      pending.delete(file);
    }
  }
  return pending.keys().next().value;
}

const deny = () => false;
export function inspectOfficeDriver({ allSources, inventory }) {
  const text = allSources.get(officeDriver);
  if (text === undefined) return { allows: deny };
  if (sha256(text) !== driverPin) return { problem: officeDriver, allows: deny };
  for (const [file, pin] of evidence) {
    if (sha256(allSources.get(file) ?? '') !== pin) return { problem: file, allows: deny };
  }
  const problem = consumerProblem(allSources, inventory);
  if (problem) return { problem, allows: deny };
  return {
    allows(file, node) {
      const source = node.getSourceFile();
      if (file !== officeDriver || source.text !== text) return false;
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      // The source digest binds the whole node, all constructor arguments
      // and callback lifetimes. Never exempt a different node on this path.
      return ts.isImportDeclaration(node) && imports.has(line);
    },
  };
}
