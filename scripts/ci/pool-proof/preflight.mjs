import ts from 'typescript';
import { walk } from './selection-program.mjs';

const source = 'packages/database/src/';
const preflight = source + 'admin-connection-preflight.ts';
const command = source + 'pilot-role-command.ts';
const adapter = source + 'pilot-role-connection.ts';

function initializer(argument, checker) {
  return checker.getSymbolAtLocation(argument)?.valueDeclaration?.initializer?.getText();
}

// The database barrel loads the K1 command even for unrelated selectors.
// Account for both lazy constructors, never the module as a whole. Neither
// the reserved release session nor the dedicated K1 login is a kernel pair.
export function isPreflightDriver(node, { file, location, syntax, checker }) {
  if (
    file !== preflight ||
    location(node) !== preflight + ':2' ||
    !ts.isImportDeclaration(node) ||
    node.moduleSpecifier.text !== 'postgres' ||
    node.importClause?.name?.text !== 'postgres' ||
    node.importClause.namedBindings ||
    node.importClause.isTypeOnly
  )
    return false;
  const uses = [];
  walk(syntax, ref => {
    if (ts.isIdentifier(ref) && ref.text === 'postgres' && ref !== node.importClause.name)
      uses.push(ref.parent);
  });
  const [admin, pilot, error] = uses;
  if (
    uses.length !== 3 ||
    location(admin) !== preflight + ':88' ||
    ts.findAncestor(admin, ts.isFunctionDeclaration)?.name?.text !== 'withServerPolicy' ||
    !ts.isCallExpression(admin) ||
    admin.parent.getText() !== 'sql = postgres(options)' ||
    initializer(admin.arguments[0], checker) !== 'resolved.config.toPostgresOptions()' ||
    location(pilot) !== preflight + ':136' ||
    ts.findAncestor(pilot, ts.isFunctionDeclaration)?.name?.text !== 'beginPilotRoleTransaction' ||
    !ts.isCallExpression(pilot) ||
    pilot.parent.left?.getText() !== 'pilotRoleCommandPool' ||
    pilot.parent.operatorToken?.kind !== ts.SyntaxKind.QuestionQuestionEqualsToken ||
    pilot.arguments.length !== 2 ||
    initializer(pilot.arguments[0], checker) !== 'process.env.K1_ROLE_COMMAND_DATABASE_URL' ||
    error.getText() !== 'postgres.PostgresError'
  )
    return false;
  const options = pilot.arguments[1];
  return (
    ts.isObjectLiteralExpression(options) &&
    options.properties.every(p => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name)) &&
    options.properties.filter(p => p.name.text === 'max').length === 1 &&
    options.properties.some(p => p.name.text === 'max' && p.initializer.getText() === '1')
  );
}

// Pin the dormant wiring. Any selector reaching for one of these entry
// points (including an aliased import) needs a separate observation.
const wiring = new Map([
  ['executePilotRole', [command + ':19', source + 'index.ts:138']],
  ['withPreflightedAdminConnection', [preflight + ':122']],
  ['withPreflightedPg17AdminConnection', [preflight + ':126']],
  [
    'withPilotRoleCommandConnection',
    [adapter + ':11', adapter + ':46', preflight + ':147', command + ':1', command + ':27'],
  ],
]);
export function checkPreflightUse(node, { errors, location }) {
  if (!ts.isIdentifier(node) && !ts.isStringLiteralLike(node)) return;
  const sites = wiring.get(node.text);
  if (sites && !sites.includes(location(node)))
    errors.push(location(node) + ' unobserved preflight driver use ' + node.text);
}
