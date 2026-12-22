import ts from 'typescript';
import { sha256 } from './rules-digest.mjs';
import { moduleEdges } from './seed-tls-import-graph.mjs';

const src = 'packages/database/src/';
const test = 'packages/database/test/';
export const officeDriver = src + 'office-registration-connection.ts';
const driverPin = '318dec72c97b7a02b27c4b85154629f3c0e6fc2808284802e7e5d784d530781a';
const evidence = new Map([
  [
    test + 'office-registration-boundaries.rls.test.ts',
    '76b4d8df81c44bf083b64588125a59db6b80ce38e984beee6b7da93369a644a8',
  ],
  [
    test + 'office-pool.fixture.ts',
    '02a0857457de1355624dc59541eb9ff916acad653808e5d0bbe3fa4836ebb609',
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

// The posture predicate must require row_security to be on. Only the opening text of that one
// exported constant, on its reviewed line, may name it; no other text in the driver may.
const controlLine = 82;
function isPostureText(node) {
  if (!ts.isTemplateHead(node)) return false;
  const declaration = node.parent.parent;
  if (
    !ts.isVariableDeclaration(declaration) ||
    declaration.initializer !== node.parent ||
    declaration.name.getText() !== 'officePostureSql'
  )
    return false;
  const statement = declaration.parent.parent;
  return (
    ts.isVariableStatement(statement) &&
    ts.isSourceFile(statement.parent) &&
    statement.getText().startsWith('export const officePostureSql = `')
  );
}

const deny = () => false;
const denied = problem => ({ problem, allows: deny, controls: deny });
export function inspectOfficeDriver({ allSources, inventory }) {
  const text = allSources.get(officeDriver);
  if (text === undefined) return denied();
  if (sha256(text) !== driverPin) return denied(officeDriver);
  for (const [file, pin] of evidence) {
    if (sha256(allSources.get(file) ?? '') !== pin) return denied(file);
  }
  const problem = consumerProblem(allSources, inventory);
  if (problem) return denied(problem);
  return {
    allows(file, node) {
      const source = node.getSourceFile();
      if (file !== officeDriver || source.text !== text) return false;
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      // The source digest binds the whole node, all constructor arguments
      // and callback lifetimes. Never exempt a different node on this path.
      return ts.isImportDeclaration(node) && imports.has(line);
    },
    controls(file, node) {
      const source = node.getSourceFile();
      if (file !== officeDriver || source.text !== text || !isPostureText(node)) return false;
      return source.getLineAndCharacterOfPosition(node.getStart()).line + 1 === controlLine;
    },
  };
}
