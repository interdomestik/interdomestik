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
const LOOSE_METHODS = new Set(['passthrough', 'loose', 'catchall', 'nonstrict']);
const ROOT_METHODS = new Set(['strict', 'describe', 'meta', 'readonly']);
const OBJECT_FACTORIES = new Set(['object', 'strictObject']);
const SCHEMA_ARG_FACTORIES = new Set([
  'array',
  'union',
  'discriminatedUnion',
  'tuple',
  'optional',
  'nullable',
  'nullish',
  'readonly',
]);
// Scalar factories (zod 4), closed: they parse one value and hold no member. Any factory that is not
// open, an object, a schema-argument factory or listed here is unrecognised, and so open (Astra r9 B31).
const SCALAR_FACTORIES = new Set(
  [
    'string number boolean bigint date symbol null undefined void never nan literal enum',
    'nativeEnum templateLiteral keyof file stringbool email guid uuid uuidv4 uuidv6 uuidv7',
    'url httpUrl emoji nanoid cuid cuid2 ulid xid ksuid ipv4 ipv6 mac cidrv4 cidrv6 base64',
    'base64url e164 jwt hostname hex hash creditCard iban currencyCode stringFormat int int32 uint32',
    'float32 float64 int64 uint64 iso.datetime iso.date iso.time iso.duration coerce.string',
    'coerce.number coerce.boolean coerce.bigint coerce.date',
  ]
    .join(' ')
    .split(' ')
);
// The runtime rebuilds custom refinements on these primitive domains. Enum/literal
// schemas only admit built-in checks, even when their values have one of these types.
const STRING_FACTORIES = new Set(
  (
    'string email guid uuid uuidv4 uuidv6 uuidv7 url httpUrl emoji nanoid cuid cuid2 ulid xid ' +
    'ksuid ipv4 ipv6 mac cidrv4 cidrv6 base64 base64url e164 jwt hostname hex hash creditCard ' +
    'iban currencyCode stringFormat iso.datetime iso.date iso.time iso.duration coerce.string'
  ).split(' ')
);
const REFINABLE_FACTORIES = new Set([
  ...STRING_FACTORIES,
  'number',
  'int',
  'int32',
  'uint32',
  'float32',
  'float64',
  'coerce.number',
  'bigint',
  'int64',
  'uint64',
  'coerce.bigint',
  'boolean',
  'coerce.boolean',
]);
const WRAPPER_KINDS = new Set(['optional', 'nullable', 'nullish', 'readonly']);
const WRAPPERS = new Set(['optional', 'nullable', 'nullish', 'readonly', 'describe', 'meta']);
// The only methods an object on a spread path may carry: none of them adds, replaces or drops a
// member or runs caller code. Anything else (extend, merge, pick, partial, refine...) is open.
const OBJECT_METHODS = new Set([...ROOT_METHODS, ...WRAPPERS]);
const openMethod = chain => chain.methods.find(m => !OBJECT_METHODS.has(m.name));
const VALUE_METHODS = new Set([
  ...WRAPPERS,
  'min',
  'max',
  'length',
  'nonempty',
  'int',
  'positive',
  'nonnegative',
  'negative',
  'nonpositive',
  'finite',
  'multipleOf',
  'gt',
  'gte',
  'lt',
  'lte',
  'regex',
  'trim',
  'toLowerCase',
  'toUpperCase',
  'startsWith',
  'endsWith',
  'includes',
  'email',
  'url',
  'uuid',
  'datetime',
  'date',
  'time',
]);

function zodNamespace(node) {
  if (!node || !ts.isIdentifier(node)) return false;
  const binding = unshadowedImport(node);
  return (
    binding?.specifier === 'zod' &&
    ['z', 'default', '*'].includes(binding.imported) &&
    !bindingMutations(node).length
  );
}

// Method chain of a Zod expression, from the root factory call outwards.
function chainOf(expression) {
  const methods = [];
  let node = unwrap(expression);
  while (node && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    if (node.questionDotToken || node.expression.questionDotToken) break;
    const receiver = unwrap(node.expression.expression);
    if (zodNamespace(receiver))
      return {
        factory: node.expression.name.text,
        args: node.arguments,
        methods: methods.toReversed(),
      };
    // Namespaced factories: z.iso.datetime(), z.coerce.number().
    if (
      receiver &&
      ts.isPropertyAccessExpression(receiver) &&
      !receiver.questionDotToken &&
      zodNamespace(receiver.expression)
    )
      return {
        factory: `${receiver.name.text}.${node.expression.name.text}`,
        args: node.arguments,
        methods: methods.toReversed(),
      };
    methods.push({ name: node.expression.name.text, args: node.arguments });
    node = receiver;
  }
  return { factory: null, reference: node, methods: methods.toReversed() };
}

const isStrictObjectChain = chain =>
  (chain.factory === 'strictObject' ||
    (chain.factory === 'object' && chain.methods.some(m => m.name === 'strict'))) &&
  !chain.methods.some(m => LOOSE_METHODS.has(m.name));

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

function schemaOperands(chain) {
  const [first, second] = chain.args;
  if (['tuple', 'union', 'discriminatedUnion'].includes(chain.factory)) {
    const arity = chain.factory === 'discriminatedUnion' ? 2 : 1;
    if (chain.args.length !== arity) return null;
    const list = unwrap(chain.factory === 'discriminatedUnion' ? second : first);
    if (!list || !ts.isArrayLiteralExpression(list)) return null;
    if (chain.factory !== 'tuple' && list.elements.length < 1) return null;
    return [...list.elements];
  }
  return first ? [first] : null;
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

function scalarRefinement(method) {
  const [callback] = method.args;
  return (
    method.name === 'refine' &&
    method.args.length === 1 &&
    (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) &&
    !callback.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword) &&
    !callback.asteriskToken
  );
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
  function inspect(value, at) {
    const chain = chainOf(value);
    const object = OBJECT_FACTORIES.has(chain.factory);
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
        return [`${object ? 'object-level' : 'unsupported schema method'} ${method.name}`];
    }
    if (!chain.factory) {
      if (!chain.reference || !ts.isIdentifier(chain.reference))
        return ['schema is not a Zod chain'];
      // Methods on aliases can be shape-changing for the resolved schema (e.g. object.min).
      if (chain.methods.some(m => !WRAPPERS.has(m.name) && !['or', 'array'].includes(m.name)))
        return ['unsupported schema method on an alias'];
      const hit = resolveSchema(chain.reference, at);
      if (!hit) return [`unresolved schema ${chain.reference.text}`];
      return [...visit(hit.init, hit.file), ...operands.flatMap(arg => visit(arg, at))];
    }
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
      const fields = new Map();
      const own = new Set();
      for (const property of value.properties) {
        if (ts.isSpreadAssignment(property)) {
          const spread = shape(property.expression, current);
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
        const field = schema(
          ts.isPropertyAssignment(property) ? property.initializer : property.name,
          current
        );
        if (field.problem) return field;
        if (isObject(field) && !field.strict) return fail('non-strict object');
        fields.set(property.name.text, field);
      }
      return { fields };
    });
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

  function apply(current, method, at) {
    const { name, args } = method;
    if (isObject(current)) {
      if (name === 'strict' && !args.length) return { ...current, strict: true };
      if (name === 'extend' && args.length === 1 && current.strict) {
        const extra = shape(args[0], at);
        return extra.problem
          ? extra
          : { ...current, fields: new Map([...current.fields, ...extra.fields]) };
      }
      if (!current.strict) return fail('non-strict object');
    }
    if (name === 'or' && args.length === 1) return closedOperands(args, at) ?? leaf('union');
    if (name === 'array' && !args.length) return leaf(name);
    if (WRAPPER_KINDS.has(name) && !args.length)
      return { kind: name, scalar: current.scalar ?? current.kind };
    if (['describe', 'meta'].includes(name)) return current;
    if (
      !isObject(current) &&
      !['trim', 'toLowerCase', 'toUpperCase'].includes(name) &&
      (VALUE_METHODS.has(name) ||
        name === 'mime' ||
        (REFINABLE_FACTORIES.has(current.scalar ?? current.kind) && scalarRefinement(method)) ||
        (name === 'check' &&
          STRING_FACTORIES.has(current.scalar ?? current.kind) &&
          args.length > 0 &&
          args.every(arg => canonicalNormalizer(arg, at))))
    )
      return current;
    return fail(`unsupported schema method ${name}`);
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
