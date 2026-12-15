// CHK-05 (design §6.3): what reaches a Drizzle write. Every spread needs parsed provenance, an
// unresolvable write value needs it itself, and no spread may follow an identity key. Ids carry the
// structural path from the function root, by construct identity (r5/r6 B8).
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import {
  bindingMutations,
  functionName,
  isAppRoute,
  isTestFile,
  isUseClientModule,
  lexicalBindings,
  lineOf,
  listSourceFiles,
  sha256,
  shortHash,
  syntaxDigest,
  textOf,
  unwrap,
} from './ast.mjs';
import { lookup, provenanceProblem } from './chk05-provenance.mjs';
import { renewalNoticeRow } from './chk05-renewal-notice.mjs';
import { createSchemaResolver, ZOD_SOURCES } from './chk05-schema.mjs';
import { structuralPath } from './chk05-structural-path.mjs';
import { createExportResolver, implementationBinding } from './units.mjs';

const TENANT_KEYS = ['tenantId', 'accessTenantId'];
const OWNER_REF_RE = /\.references\(\s*\(\)\s*=>\s*(user|tenants)\.id\b/u;

// Identity keys: tenant keys plus every schema property whose column references user.id or tenants.id.
export function identityKeys(root) {
  const keys = new Set(TENANT_KEYS);
  for (const file of listSourceFiles(root, ['packages/database/src/schema'])) {
    const sf = ts.createSourceFile(
      file,
      fs.readFileSync(path.join(root, file), 'utf8'),
      ts.ScriptTarget.Latest,
      true
    );
    sf.forEachChild(function visit(node) {
      if (ts.isPropertyAssignment(node) && OWNER_REF_RE.test(node.initializer.getText()))
        keys.add(node.name.getText());
      node.forEachChild(visit);
    });
  }
  return keys;
}

function builderAssignments(reference, decl) {
  // NodeFlags.Const without a bit mask: `const` lists, and `await using` lists (Const|Using) start with `await`.
  const keyword = decl.parent.getFirstToken()?.kind;
  if (keyword === ts.SyntaxKind.ConstKeyword || keyword === ts.SyntaxKind.AwaitKeyword) return [];
  return bindingMutations(reference, decl)
    .filter(
      effect =>
        ts.isBinaryExpression(effect) &&
        effect.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(effect.left) &&
        lexicalBindings(effect.left)[0] === decl
    )
    .map(effect => effect.right);
}

function builderDeclaration(node, seen) {
  const [decl, duplicate] = lexicalBindings(node);
  if (!decl || duplicate || !ts.isVariableDeclaration(decl) || seen.has(decl)) return null;
  return ts.isIdentifier(decl.name) ? decl : null;
}

function builderRoot(receiver, operation) {
  const seen = new Set();
  const candidates = [receiver];
  while (candidates.length) {
    const node = unwrap(candidates.pop());
    if (!node) continue;
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      if (node.expression.name.text === operation) return node;
      candidates.push(node.expression.expression);
    } else if (ts.isIdentifier(node)) {
      const decl = builderDeclaration(node, seen);
      if (!decl) continue;
      seen.add(decl);
      candidates.push(...builderAssignments(node, decl), decl.initializer);
    }
  }
  return null;
}

// Drizzle writes: .values(arg) / .set(arg) after .insert( / .update(, and onConflictDoUpdate({ set }).
// An upsert config is read only as an inline object literal whose members are plain: its `set` key
// matched by name, quoted or not; any other config is a write with an unresolved config, never
// followed through bindings (Astra r9 B32).
function writeOf(call) {
  if (!ts.isPropertyAccessExpression(call.expression)) return null;
  const method = call.expression.name.text;
  if (method !== 'values' && method !== 'set' && method !== 'onConflictDoUpdate') return null;
  const op = method === 'set' ? 'update' : 'insert';
  const root = builderRoot(call.expression.expression, op);
  if (!root) return null;
  const table = textOf(root.arguments[0] ?? root);
  if (method === 'onConflictDoUpdate') return upsertOf(call, table);
  return { op, table, arg: call.arguments[0] };
}

const PLAIN_MEMBER = p => ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p);

function upsertOf(call, table) {
  const config = unwrap(call.arguments[0]);
  const members = config && ts.isObjectLiteralExpression(config) ? config.properties : null;
  // Any computed key, `['set']` included, is unresolved (r10 B32); a quoted 'set' is the key set;
  // a second `set` replaces the first at run time.
  const keyOf = p => (ts.isComputedPropertyName(p.name) ? '?' : propertyKey(p.name));
  const keys = members?.every(PLAIN_MEMBER) ? members.map(keyOf) : ['?'];
  if (keys.includes('?') || keys.filter(key => key === 'set').length > 1)
    return { op: 'upsert', table, arg: config ?? call, configProblem: true };
  const set = members.find(p => propertyKey(p.name) === 'set');
  if (!set) return null;
  return { op: 'upsert', table, arg: ts.isPropertyAssignment(set) ? set.initializer : set.name };
}

// Check the backing binding as well as an alias to it or to one of its properties.
function mutatedBatch(expression, depth = 0) {
  const value = unwrap(expression);
  if (!value) return false;
  if (depth > 8) return true;
  if (ts.isPropertyAccessExpression(value) || ts.isElementAccessExpression(value))
    return mutatedBatch(value.expression, depth + 1);
  if (!ts.isIdentifier(value)) return false;
  const [decl] = lexicalBindings(value);
  if (bindingMutations(value, decl).length) return true;
  if (!decl || !ts.isVariableDeclaration(decl)) return false;
  return mutatedBatch(decl.initializer, depth + 1);
}

// Inspect every literal row. A mutation can change what reaches .values(), even when the
// initializer was empty or came from a parse.
function resolveObjects(expression, batch, depth = 0) {
  const value = unwrap(expression);
  if (!value || depth > 8) return { unresolved: [{ value: expression }] };
  if (ts.isObjectLiteralExpression(value)) return { objects: [value] };
  if (ts.isArrayLiteralExpression(value)) {
    const parts = value.elements.map(element => resolveObjects(element, batch, depth + 1));
    return {
      objects: parts.flatMap(p => p.objects ?? []),
      unresolved: parts.flatMap(p => p.unresolved ?? []),
    };
  }
  if (batch && mutatedBatch(value))
    return { unresolved: [{ value, problem: 'mutable batch provenance' }] };
  const binding = ts.isIdentifier(value) && lookup(value);
  const inner = binding?.kind === 'const' && !binding.key && unwrap(binding.decl.initializer);
  if (
    inner &&
    (ts.isObjectLiteralExpression(inner) ||
      ts.isArrayLiteralExpression(inner) ||
      ts.isIdentifier(inner))
  )
    return resolveObjects(inner, batch, depth + 1);
  return { unresolved: [{ value }] };
}

function writeBinding(resolver, file, node) {
  const mutations = new Map();
  const binding = implementationBinding(
    resolver,
    { file, decl: node },
    {
      localBindings(identifier) {
        const declarations = lexicalBindings(identifier);
        if (declarations.length !== 1) return declarations;
        const [declaration] = declarations;
        const effects = bindingMutations(identifier, declaration);
        for (const effect of effects) {
          if (!mutations.has(effect)) {
            mutations.set(effect, [
              identifier.getSourceFile().fileName,
              effect.getSourceFile() === node.getSourceFile() &&
                effect.getStart() < node.getStart(),
              syntaxDigest(effect),
            ]);
          }
        }
        return [...declarations, ...effects];
      },
    }
  );
  if (!mutations.size) return binding;
  const effects = [...mutations.keys()].sort((a, b) => a.pos - b.pos);
  return sha256(JSON.stringify([binding, effects.map(effect => mutations.get(effect))]));
}

function spreadProblems(property, ctx, identitySeen) {
  const problems = identitySeen ? [`spread after identity key ${identitySeen}`] : [];
  const problem = provenanceProblem(property.expression, ctx);
  if (problem) problems.push(`spread ${textOf(property.expression).slice(0, 40)}: ${problem}`);
  return problems;
}

// The key a property name denotes: `tenantId`, 'tenantId' and ['tenantId'] are the same key.
function propertyKey(name) {
  if (!name) return '?';
  const literal = ts.isComputedPropertyName(name) ? unwrap(name.expression) : name;
  if (ts.isIdentifier(literal) && !ts.isComputedPropertyName(name)) return literal.text;
  return ts.isStringLiteralLike(literal) || ts.isNumericLiteral(literal) ? literal.text : '?';
}

function analyseObject(object, ctx, keys) {
  const problems = [];
  const lines = [];
  const order = [];
  let identitySeen = null;
  for (const property of object.properties) {
    if (!ts.isSpreadAssignment(property)) {
      const key = property.name?.getText() ?? '?';
      order.push(key);
      const name = propertyKey(property.name);
      if (keys.has(name) && !identitySeen) identitySeen = name;
      continue;
    }
    order.push(`...${textOf(property.expression)}`);
    const found = spreadProblems(property, ctx, identitySeen);
    problems.push(...found);
    if (found.length) lines.push(lineOf(property));
  }
  return { problems, order, lines };
}

// The finding of one write, or null when every value has parsed provenance. An upsert config that
// is not an inline literal of plain members is one unresolved value, never followed (r9 B32).
const CONFIG_PROBLEM = 'onConflictDoUpdate config is not an inline object literal';
function writeFinding(node, write, ctx, keys) {
  const { objects = [], unresolved = [] } = write.configProblem
    ? { unresolved: [{ value: write.arg, problem: CONFIG_PROBLEM }] }
    : resolveObjects(renewalNoticeRow(node, write, ctx) ?? write.arg, write.op === 'insert');
  const problems = [];
  const lines = [];
  for (const { value, problem: reason } of unresolved) {
    const problem = reason ?? provenanceProblem(value, ctx);
    if (!problem) continue;
    problems.push(`write value ${textOf(value).slice(0, 40)}: ${problem}`);
    lines.push(lineOf(value));
  }
  const order = [];
  for (const object of objects) {
    const result = analyseObject(object, ctx, keys);
    problems.push(...result.problems);
    lines.push(...result.lines);
    order.push(result.order.join(','));
  }
  if (!problems.length) return null;
  const { path: where, ambiguous } = structuralPath(node);
  const content = shortHash([...order, ...unresolved.map(({ value }) => textOf(value))].join('|'));
  const id = `${ctx.file}#${functionName(node)}#${where}#${write.op}(${write.table})#${content}`;
  return {
    id: ambiguous ? `ambiguous:${id}` : id,
    file: ctx.file,
    line: Math.min(...lines),
    message: problems.join('; '),
    ambiguous,
  };
}

export const CHK05 = {
  id: 'CHK-05',
  multiset: true,
  sources: [
    'ast.mjs',
    'units.mjs',
    'chk05.mjs',
    'chk05-renewal-notice.mjs',
    'chk05-structural-path.mjs',
    ...ZOD_SOURCES,
    'chk05-provenance.mjs',
  ],
  needsRegistry: false,
  run({ root, files, parse }) {
    const keys = identityKeys(root);
    const resolver = createExportResolver(root, parse);
    const resolveSchema = createSchemaResolver(root, resolver);
    const findings = [];
    const bindings = [];
    let units = 0;
    for (const file of files) {
      if (isTestFile(file)) continue;
      const sf = parse(file);
      if (!isAppRoute(file) && isUseClientModule(sf)) continue;
      const ctx = { root, file, parse, resolveSchema, resolver };
      sf.forEachChild(function visit(node) {
        node.forEachChild(visit);
        const write = ts.isCallExpression(node) && writeOf(node);
        if (!write) return;
        units += 1;
        const finding = writeFinding(node, write, ctx, keys);
        if (finding) {
          findings.push(finding);
          bindings.push(writeBinding(resolver, file, node));
        }
      });
    }
    return { units, findings, bindings };
  },
};
