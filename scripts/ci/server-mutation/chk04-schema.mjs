import ts from 'typescript';

import { bindingMutations, resolveModule, unshadowedImport, unwrap } from './ast.mjs';
import {
  OBJECT_FACTORIES,
  SCHEMA_ARG_FACTORIES,
  SCALAR_FACTORIES,
  STRING_FACTORIES,
  REFINABLE_FACTORIES,
  WRAPPER_KINDS,
  VALUE_METHODS,
  chainOf,
  schemaOperands,
  scalarRefinement,
} from './schema-syntax.mjs';

// CHK-04 checks the declared result of schema construction. Shape composition can preserve
// strictness here; CHK-05 keeps its narrower rules for provenance of a spread into a write.
export function actionSchemaProblem(expression, file, ctx) {
  const visiting = new Set();
  let visits = 0;
  const fail = problem => ({ problem });
  const leaf = kind => ({ kind });
  const isObject = schema => schema.kind === 'object';
  const normalizers = new Set([
    'trim',
    'toLowerCase',
    'toUpperCase',
    'normalizeNFC',
    'normalizeNFKC',
  ]);

  function visit(node, at, inspect) {
    const value = unwrap(node);
    if (!value) return fail('missing schema operand');
    if (visiting.has(value)) return fail('cyclic schema');
    if (++visits > 5000 || visiting.size >= 32) return fail('schema too large to resolve');
    visiting.add(value);
    const result = inspect(value, at);
    visiting.delete(value);
    return result;
  }

  function shape(node, at) {
    return visit(node, at, (value, current) => {
      if (ts.isIdentifier(value)) {
        const hit = ctx.resolveSchema(value, current);
        return hit ? shape(hit.init, hit.file) : fail('unresolved object shape');
      }
      if (
        ts.isPropertyAccessExpression(value) &&
        !value.questionDotToken &&
        value.name.text === 'shape'
      ) {
        const source = schema(value.expression, current);
        if (source.problem) return source;
        return isObject(source) ? source : fail('shape is not from a resolved object');
      }
      if (!ts.isObjectLiteralExpression(value)) return fail('object shape is not a literal');
      return shapeFields(value.properties, current);
    });
  }

  function shapeFields(properties, at) {
    const fields = new Map();
    const own = new Set();
    for (const property of properties) {
      if (ts.isSpreadAssignment(property)) {
        const spread = shape(property.expression, at);
        if (spread.problem) return spread;
        for (const [key, field] of spread.fields) fields.set(key, field);
        continue;
      }
      if (
        (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) ||
        ts.isComputedPropertyName(property.name) ||
        own.has(property.name.text)
      )
        return fail('shape member is not a unique plain property');
      own.add(property.name.text);
      const field = closedShapeField(property, at);
      if (field.problem) return field;
      fields.set(property.name.text, field);
    }
    return { fields };
  }

  function closedShapeField(property, at) {
    const field = schema(
      ts.isPropertyAssignment(property) ? property.initializer : property.name,
      at
    );
    if (field.problem) return field;
    if (isObject(field) && !field.strict) return fail('non-strict object');
    return field;
  }

  function closedOperands(args, at) {
    for (const arg of args) {
      const result = schema(arg, at);
      if (result.problem) return result;
      if (isObject(result) && !result.strict) return fail('non-strict object');
    }
    return null;
  }

  function canonicalNormalizer(arg, at) {
    if (
      !ts.isPropertyAccessExpression(arg) ||
      arg.questionDotToken ||
      !ts.isIdentifier(arg.expression) ||
      !normalizers.has(arg.name.text)
    )
      return false;
    const binding = unshadowedImport(arg.expression);
    const source = binding && resolveModule(ctx.root, at, binding.specifier);
    return Boolean(
      source &&
      !bindingMutations(arg.expression).length &&
      ctx.resolver.resolve(source, binding.imported)?.file ===
        'apps/web/src/lib/safe-action.normalizers.ts' &&
      binding.imported === 'actionNormalizers'
    );
  }

  function base(chain, at) {
    if (!chain.factory) return visit(chain.reference, at, reference);
    if (OBJECT_FACTORIES.has(chain.factory)) {
      const result = shape(chain.args[0], at);
      return result.problem
        ? result
        : { ...result, kind: 'object', strict: chain.factory === 'strictObject' };
    }
    if (SCHEMA_ARG_FACTORIES.has(chain.factory)) {
      const args = schemaOperands(chain);
      if (!args) return fail('invalid schema operands');
      if (WRAPPER_KINDS.has(chain.factory)) {
        const inner = schema(args[0], at);
        if (inner.problem) return inner;
        return apply(inner, { name: chain.factory, args: [] }, at);
      }
      return closedOperands(args, at) ?? leaf(chain.factory);
    }
    return SCALAR_FACTORIES.has(chain.factory)
      ? leaf(chain.factory)
      : fail(`unsupported factory z.${chain.factory}`);
  }

  function reference(value, at) {
    if (ts.isIdentifier(value)) {
      const hit = ctx.resolveSchema(value, at);
      return hit ? schema(hit.init, hit.file) : fail(`unresolved schema ${value.text}`);
    }
    if (ts.isPropertyAccessExpression(value) && !value.questionDotToken) {
      const result = shape(value.expression, at);
      return result.problem
        ? result
        : (result.fields.get(value.name.text) ?? fail('unresolved shape member'));
    }
    if (
      ts.isCallExpression(value) &&
      !value.questionDotToken &&
      ts.isIdentifier(value.expression) &&
      value.arguments.every(arg => ts.isNumericLiteral(arg))
    ) {
      const hit = ctx.resolveSchema(value.expression, at, true);
      const fn = hit?.decl;
      const statement = fn?.body?.statements[0];
      if (
        fn &&
        fn.body?.statements.length === 1 &&
        ts.isReturnStatement(statement) &&
        !fn.asteriskToken &&
        !fn.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword) &&
        fn.parameters.length === value.arguments.length &&
        fn.parameters.every(p => ts.isIdentifier(p.name) && !p.initializer && !p.dotDotDotToken)
      )
        return schema(statement.expression, hit.file);
    }
    return fail('schema is not a resolved Zod expression');
  }

  function applyObjectMethod(current, method, at) {
    const { name, args } = method;
    if (name === 'strict' && !args.length) return { ...current, strict: true };
    if (name === 'extend' && args.length === 1 && current.strict) {
      const extra = shape(args[0], at);
      return extra.problem
        ? extra
        : { ...current, fields: new Map([...current.fields, ...extra.fields]) };
    }
    return current.strict ? null : fail('non-strict object');
  }

  function apply(current, method, at) {
    const { name, args } = method;
    if (isObject(current)) {
      const result = applyObjectMethod(current, method, at);
      if (result) return result;
    }
    if (name === 'or' && args.length === 1) return closedOperands(args, at) ?? leaf('union');
    if (name === 'array' && !args.length) return leaf(name);
    if (WRAPPER_KINDS.has(name) && !args.length)
      return { kind: name, scalar: current.scalar ?? current.kind };
    if (['describe', 'meta'].includes(name)) return current;
    if (preservesScalar(current, method, at)) return current;
    return fail(`unsupported schema method ${name}`);
  }

  function preservesScalar(current, method, at) {
    const { name, args } = method;
    if (isObject(current) || ['trim', 'toLowerCase', 'toUpperCase'].includes(name)) return false;
    const scalar = current.scalar ?? current.kind;
    return (
      VALUE_METHODS.has(name) ||
      name === 'mime' ||
      (REFINABLE_FACTORIES.has(scalar) && scalarRefinement(method)) ||
      (name === 'check' &&
        STRING_FACTORIES.has(scalar) &&
        args.length > 0 &&
        args.every(arg => canonicalNormalizer(arg, at)))
    );
  }

  function schema(node, at) {
    return visit(node, at, (value, current) => {
      const chain = chainOf(value);
      let result = chain.reference === value ? reference(value, current) : base(chain, current);
      for (const method of chain.methods) {
        if (result.problem) break;
        result = apply(result, method, current);
      }
      return result;
    });
  }

  const checked = schema(expression, file);
  return (
    checked.problem ??
    (isObject(checked) && checked.strict ? null : 'schema root is not a strict object')
  );
}
