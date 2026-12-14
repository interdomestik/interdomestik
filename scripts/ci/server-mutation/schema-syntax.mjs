import ts from 'typescript';

import { bindingMutations, unshadowedImport, unwrap } from './ast.mjs';

export const OBJECT_FACTORIES = new Set(['object', 'strictObject']);
export const SCHEMA_ARG_FACTORIES = new Set([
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
export const SCALAR_FACTORIES = new Set(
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
export const STRING_FACTORIES = new Set(
  (
    'string email guid uuid uuidv4 uuidv6 uuidv7 url httpUrl emoji nanoid cuid cuid2 ulid xid ' +
    'ksuid ipv4 ipv6 mac cidrv4 cidrv6 base64 base64url e164 jwt hostname hex hash creditCard ' +
    'iban currencyCode stringFormat iso.datetime iso.date iso.time iso.duration coerce.string'
  ).split(' ')
);
export const REFINABLE_FACTORIES = new Set([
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
export const WRAPPER_KINDS = new Set(['optional', 'nullable', 'nullish', 'readonly']);
export const WRAPPERS = new Set([
  'optional',
  'nullable',
  'nullish',
  'readonly',
  'describe',
  'meta',
]);
export const VALUE_METHODS = new Set([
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
export function chainOf(expression) {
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

const LOOSE_METHODS = new Set(['passthrough', 'loose', 'catchall', 'nonstrict']);

export const isStrictObjectChain = chain =>
  (chain.factory === 'strictObject' ||
    (chain.factory === 'object' && chain.methods.some(m => m.name === 'strict'))) &&
  !chain.methods.some(m => LOOSE_METHODS.has(m.name));

export function schemaOperands(chain) {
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

export function scalarRefinement(method) {
  const [callback] = method.args;
  return (
    method.name === 'refine' &&
    method.args.length === 1 &&
    (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) &&
    !callback.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword) &&
    !callback.asteriskToken
  );
}
