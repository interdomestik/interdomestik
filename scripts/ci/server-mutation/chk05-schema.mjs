// CHK-05 schema side (design §6.3, r3 B4, r4 B4, r5): a parse gives provenance only when its schema
// resolves to a strict Zod object and the schema along the spread path has no unconstrained or
// loose member and no shape-changing object-level API.
import ts from 'typescript';

import {
  bindingMutations,
  importCount,
  lexicalBindings,
  resolveModule,
  unshadowedImport,
  unwrap,
} from './ast.mjs';
import {
  OBJECT_FACTORIES,
  SCHEMA_ARG_FACTORIES,
  SCALAR_FACTORIES,
  REFINABLE_FACTORIES,
  WRAPPERS,
  VALUE_METHODS,
  chainOf,
  isStrictObjectChain,
  schemaOperands,
  scalarRefinement,
} from './schema-syntax.mjs';

export const ZOD_SOURCES = ['chk05-schema.mjs', 'schema-syntax.mjs'];

const OPEN_FACTORIES = new Set([
  'unknown',
  'any',
  'record',
  'looseObject',
  'map',
  'set',
  'custom',
  'instanceof',
  'lazy',
  'promise',
  'function',
  'intersection',
]);
const ROOT_METHODS = new Set(['strict', 'describe', 'meta', 'readonly']);
// The only methods an object on a spread path may carry: none of them adds, replaces or drops a
// member or runs caller code. Anything else (extend, merge, pick, partial, refine...) is open.
const OBJECT_METHODS = new Set([...ROOT_METHODS, ...WRAPPERS]);
const openMethod = chain => chain.methods.find(m => !OBJECT_METHODS.has(m.name));

function schemaDeclaration(file, decl, allowFunction) {
  if (allowFunction && ts.isFunctionDeclaration(decl))
    return decl.name && !bindingMutations(decl.name, decl).length ? { file, decl } : null;
  if (!ts.isVariableDeclaration(decl) || !ts.isVarConst(decl) || !ts.isIdentifier(decl.name))
    return null;
  if (bindingMutations(decl.name, decl).length) return null;
  return { file, init: decl.initializer };
}

// Resolves a schema identifier to its `const` initializer (same file or a repository import).
export function createSchemaResolver(root, exportResolver) {
  return function resolveSchema(identifier, file, allowFunction = false) {
    const matches = lexicalBindings(identifier);
    if (matches.length) {
      const [decl] = matches;
      if (matches.length !== 1 || importCount(identifier.getSourceFile(), identifier.text))
        return null;
      return schemaDeclaration(file, decl, allowFunction);
    }
    const imported = unshadowedImport(identifier);
    if (!imported || bindingMutations(identifier).length) return null;
    const target = resolveModule(root, file, imported.specifier);
    const hit = target && exportResolver.resolve(target, imported.imported);
    return hit?.decl ? schemaDeclaration(hit.file, hit.decl, allowFunction) : null;
  };
}

function objectMembers(chain) {
  if (!isStrictObjectChain(chain)) return ['non-strict object'];
  const shape = unwrap(chain.args[0]);
  if (!shape || !ts.isObjectLiteralExpression(shape)) return ['object shape is not a literal'];
  const keys = new Set();
  for (const property of shape.properties) {
    if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property))
      return ['shape member is not a plain property'];
    if (ts.isComputedPropertyName(property.name) || keys.has(property.name.text))
      return ['computed or duplicate shape key'];
    keys.add(property.name.text);
  }
  return shape.properties;
}

function methodOperands(chain, object) {
  const operands = [];
  let refinable = REFINABLE_FACTORIES.has(chain.factory);
  for (const method of chain.methods) {
    if (method.name === 'or' && method.args.length === 1) {
      operands.push(method.args[0]);
      refinable = false;
    } else if (method.name === 'array' && !method.args.length) refinable = false;
    else if (
      !(object ? OBJECT_METHODS : VALUE_METHODS).has(method.name) &&
      !(refinable && scalarRefinement(method))
    )
      return { problem: `${object ? 'object-level' : 'unsupported schema method'} ${method.name}` };
  }
  return { operands };
}

// A union's receiver is visited as part of its ordinary chain; visit each .or() branch as well.
export function openReasons(expression, file, resolveSchema) {
  let visits = 0;
  const active = new Set();
  function visit(expr, at) {
    const value = unwrap(expr);
    if (!value) return ['schema operand is missing'];
    if (++visits > 5000 || active.size >= 32) return ['schema too large to resolve'];
    if (active.has(value)) return ['cyclic schema'];
    active.add(value);
    const reasons = inspect(value, at);
    active.delete(value);
    return reasons;
  }
  function inspectAlias(chain, operands, at) {
    if (!chain.reference || !ts.isIdentifier(chain.reference)) return ['schema is not a Zod chain'];
    // Methods on aliases can be shape-changing for the resolved schema (e.g. object.min).
    if (chain.methods.some(m => !WRAPPERS.has(m.name) && !['or', 'array'].includes(m.name)))
      return ['unsupported schema method on an alias'];
    const hit = resolveSchema(chain.reference, at);
    if (!hit) return [`unresolved schema ${chain.reference.text}`];
    return [...visit(hit.init, hit.file), ...operands.flatMap(arg => visit(arg, at))];
  }
  function inspect(value, at) {
    const chain = chainOf(value);
    const object = OBJECT_FACTORIES.has(chain.factory);
    const { operands, problem } = methodOperands(chain, object);
    if (problem) return [problem];
    if (!chain.factory) return inspectAlias(chain, operands, at);
    if (OPEN_FACTORIES.has(chain.factory)) return [`z.${chain.factory}`];
    if (object) {
      const members = objectMembers(chain);
      if (typeof members[0] === 'string') return members;
      operands.push(...members.map(p => (ts.isPropertyAssignment(p) ? p.initializer : p.name)));
    } else if (SCHEMA_ARG_FACTORIES.has(chain.factory)) {
      const args = schemaOperands(chain);
      if (!args) return [`invalid operands for z.${chain.factory}`];
      operands.push(...args);
    } else if (!SCALAR_FACTORIES.has(chain.factory)) {
      return [`unrecognised factory z.${chain.factory}`];
    }
    const reasons = [];
    for (const arg of operands) {
      reasons.push(...visit(arg, at));
      if (visits > 5000) break;
    }
    return reasons;
  }
  return visit(expression, file);
}

// A parse root must be a strict object whose root methods preserve that object.
export function rootProblem(expression, file, resolveSchema) {
  let value = unwrap(expression);
  let at = file;
  const seen = new Set();
  while (value && ts.isIdentifier(value)) {
    if (seen.has(value) || seen.size >= 32) return 'cyclic or overly deep schema';
    seen.add(value);
    const hit = resolveSchema(value, at);
    if (!hit) return `unresolved schema ${value.text}`;
    value = unwrap(hit.init);
    at = hit.file;
  }
  const chain = chainOf(value);
  if (!isStrictObjectChain(chain)) return 'parse schema is not a strict object';
  const extra = chain.methods.find(m => !ROOT_METHODS.has(m.name));
  return extra ? `parse schema adds ${extra.name}` : null;
}

// Why an intermediate object on a spread path is not closed, or null (§6.3, Astra r2 B12).
function intermediateProblem(chain, where) {
  if (!isStrictObjectChain(chain)) return `non-strict object at ${where}`;
  const changing = openMethod(chain);
  return changing ? `object-level ${changing.name} at ${where}` : null;
}

// Schema expression of a member path inside a strict object schema, `{ problem }` when an object
// between the root and the member is not closed, or null when the path cannot be resolved. The root
// itself is judged by rootProblem.
export function memberSchema(expression, file, path, resolveSchema) {
  let value = unwrap(expression);
  let at = file;
  for (const [index, key] of path.entries()) {
    for (let hops = 0; value && ts.isIdentifier(value) && hops < 6; hops += 1) {
      const hit = resolveSchema(value, at);
      if (!hit) return null;
      value = unwrap(hit.init);
      at = hit.file;
    }
    const chain = chainOf(value);
    if (!OBJECT_FACTORIES.has(chain.factory)) return null;
    const problem = index > 0 && intermediateProblem(chain, path.slice(0, index).join('.'));
    if (problem) return { problem };
    const shape = unwrap(chain.args[0]);
    const member =
      shape &&
      ts.isObjectLiteralExpression(shape) &&
      shape.properties.find(p => p.name?.getText() === key);
    if (!member || !ts.isPropertyAssignment(member)) return null;
    value = unwrap(member.initializer);
  }
  return { expression: value, file: at };
}
