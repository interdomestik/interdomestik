import assert from 'node:assert/strict';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';

function member(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression))
    return node.argumentExpression.text;
}

function processEnv(node) {
  return (
    member(node) === 'env' && ts.isIdentifier(node.expression) && node.expression.text === 'process'
  );
}

const symbolic = (kind, ...parts) => ({ kind, parts });
const known = value => value === null || typeof value !== 'object' || Array.isArray(value);
const environment = Symbol('process.env');
const project = Symbol('testInfo.project');

function truth(value) {
  if (known(value)) return Boolean(value);
  if (value.kind === '||' || value.kind === '&&') return combine(value.kind, ...value.parts);
  if (value.kind === 'truth' || value.kind === 'not') return value;
  return symbolic('truth', value);
}

const negate = value => (known(value) ? !value : symbolic('not', value));

function combine(operator, left, right) {
  const lhs = truth(left);
  const rhs = truth(right);
  if (operator === '||') {
    if (lhs === true || rhs === true) return true;
    if (lhs === false) return rhs;
    if (rhs === false) return lhs;
  } else {
    if (lhs === false || rhs === false) return false;
    if (lhs === true) return rhs;
    if (rhs === true) return lhs;
  }
  return symbolic(operator, lhs, rhs);
}

function declarationOf(node, checker) {
  const symbol = checker.getSymbolAtLocation(node);
  return (symbol?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol)
    ?.valueDeclaration;
}

function returnedExpression(body) {
  if (!ts.isBlock(body)) return body;
  const [statement] = body.statements;
  if (body.statements.length === 1 && ts.isReturnStatement(statement)) return statement.expression;
}

// Specialize the predicate with the inputs of each lane. Keep expressions that need
// a browser, a database or other runtime values symbolic. Never execute E2E source.
function specialize(node, { checker, lane, bindings = new Map(), visiting = new Set() }) {
  const inputs = { checker, lane, bindings, visiting };
  const value = child => specialize(child, inputs);
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node))
    return value(node.expression);
  if (processEnv(node)) return environment;
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const name = member(node) ?? value(node.argumentExpression);
    if (name === 'project') return project;
    const receiver = value(node.expression);
    if (receiver === project && name === 'name') return lane.project;
    if (receiver === environment && typeof name === 'string')
      return Object.hasOwn(lane.env, name) ? lane.env[name] : undefined;
    return symbolic(node.kind, receiver, name);
  }
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isArrayLiteralExpression(node)) {
    const items = node.elements.map(value);
    return items.every(known) ? items : symbolic('array', ...items);
  }
  if (ts.isIdentifier(node)) {
    const decl = declarationOf(node, checker);
    if (bindings.has(decl)) return bindings.get(decl);
    if (decl && !visiting.has(decl)) {
      const nested = { ...inputs, visiting: new Set([...visiting, decl]) };
      if (
        ts.isVariableDeclaration(decl) &&
        decl.parent.flags & ts.NodeFlags.Const &&
        decl.initializer
      )
        return specialize(decl.initializer, nested);
      if (ts.isBindingElement(decl)) {
        const name = decl.propertyName ?? decl.name;
        const initializer = decl.parent.parent.initializer;
        if (initializer && ts.isIdentifier(name)) {
          const receiver = specialize(initializer, nested);
          if (receiver === project && name.text === 'name') return lane.project;
          if (receiver === environment) {
            const raw = Object.hasOwn(lane.env, name.text) ? lane.env[name.text] : undefined;
            return raw ?? (decl.initializer && specialize(decl.initializer, nested));
          }
        }
      }
    }
  }
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken)
    return negate(truth(value(node.operand)));
  if (ts.isBinaryExpression(node)) {
    const left = value(node.left);
    const right = value(node.right);
    const operator = node.operatorToken.getText();
    if (operator === '||' && known(left)) return left || right;
    if (operator === '&&' && known(left)) return left && right;
    if (operator === '??' && known(left)) return left ?? right;
    if (operator === '===' || operator === '!==') {
      if (known(left) && known(right)) return operator === '===' ? left === right : left !== right;
    }
    return symbolic(operator, left, right);
  }
  if (ts.isConditionalExpression(node)) {
    const condition = truth(value(node.condition));
    if (known(condition)) return value(condition ? node.whenTrue : node.whenFalse);
  }
  if (ts.isCallExpression(node)) {
    const callee = node.expression;
    const args = node.arguments.map(value);
    if (ts.isIdentifier(callee) && callee.text === 'Boolean') return truth(args[0]);
    const name = member(callee);
    if (name !== undefined) {
      const receiver = value(callee.expression);
      if (typeof receiver === 'string' && name === 'trim' && args.length === 0)
        return receiver.trim();
      if (receiver == null && callee.questionDotToken) return undefined;
      if (args.length === 1 && typeof args[0] === 'string') {
        if (name === 'includes' && (typeof receiver === 'string' || Array.isArray(receiver)))
          return receiver.includes(args[0]);
        if (typeof receiver === 'string' && name === 'startsWith')
          return receiver.startsWith(args[0]);
        if (typeof receiver === 'string' && name === 'endsWith') return receiver.endsWith(args[0]);
      }
    }
    const decl = declarationOf(callee, checker);
    const fn = decl && ts.isVariableDeclaration(decl) ? decl.initializer : decl;
    if (fn && ts.isFunctionLike(fn) && fn.body && !visiting.has(fn)) {
      const result = returnedExpression(fn.body);
      if (result) {
        const parameters = new Map(bindings);
        for (const [index, parameter] of fn.parameters.entries()) {
          // An unresolved TestInfo parameter still represents the same project in both lanes.
          if (index < args.length) parameters.set(parameter, args[index]);
        }
        return specialize(result, {
          ...inputs,
          bindings: parameters,
          visiting: new Set([...visiting, fn]),
        });
      }
    }
  }
  const parts = [];
  ts.forEachChild(node, child => {
    if (!ts.isTypeNode(child)) parts.push(value(child));
  });
  return symbolic(node.kind, ...(parts.length ? parts : [node.getText()]));
}

function skipPredicate(call, { checker, lane }) {
  const value = node => specialize(node, { checker, lane });
  let reached = true;
  for (let child = call, parent = child.parent; parent; child = parent, parent = child.parent) {
    const branch = ts.isIfStatement(parent)
      ? [parent.expression, parent.thenStatement]
      : ts.isConditionalExpression(parent) && [parent.condition, parent.whenTrue];
    if (branch && child !== branch[0]) {
      const positive = child === branch[1];
      const condition = truth(value(branch[0]));
      reached = combine('&&', reached, positive ? condition : negate(condition));
    }
    if (ts.isBinaryExpression(parent) && child === parent.right) {
      const operator = parent.operatorToken.getText();
      if (operator === '&&' || operator === '||') {
        const condition = truth(value(parent.left));
        reached = combine('&&', reached, operator === '&&' ? condition : negate(condition));
      }
    }
  }
  function skipFor(callee) {
    if (ts.isParenthesizedExpression(callee)) return skipFor(callee.expression);
    if (ts.isConditionalExpression(callee)) {
      const condition = truth(value(callee.condition));
      return combine(
        '||',
        combine('&&', condition, skipFor(callee.whenTrue)),
        combine('&&', negate(condition), skipFor(callee.whenFalse))
      );
    }
    if (member(callee) === 'describe') return negate(truth(reached));
    if (!['skip', 'fixme'].includes(member(callee))) return false;
    const [predicate] = call.arguments;
    if (!predicate || ts.isStringLiteralLike(predicate) || member(callee.expression) === 'describe')
      return truth(reached);
    if (ts.isFunctionLike(predicate) && predicate.body)
      return combine('&&', reached, value(returnedExpression(predicate.body) ?? predicate.body));
    return combine('&&', reached, value(predicate));
  }
  return skipFor(call.expression);
}

function hasSkipOrDescribe(callee) {
  if (ts.isParenthesizedExpression(callee)) return hasSkipOrDescribe(callee.expression);
  if (ts.isConditionalExpression(callee))
    return hasSkipOrDescribe(callee.whenTrue) || hasSkipOrDescribe(callee.whenFalse);
  return ['skip', 'fixme', 'describe'].includes(member(callee));
}

export function assertSkipParity(sources, lanes) {
  const files = new Map([...sources].map(([file, { text }]) => [path.resolve(file), text]));
  const options = {
    allowJs: true,
    noLib: true,
    types: [],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  };
  const host = ts.createCompilerHost(options);
  host.fileExists = file => files.has(file);
  host.readFile = file => files.get(file);
  host.getSourceFile = (file, version) => {
    if (files.has(file)) return ts.createSourceFile(file, files.get(file), version, true);
  };
  const program = ts.createProgram([...files.keys()], options, host);
  const checker = program.getTypeChecker();
  let checked = 0;
  for (const [file, { phases }] of sources) {
    const source = program.getSourceFile(path.resolve(file));
    assert.equal(
      program.getSyntacticDiagnostics(source).length,
      0,
      `${file}: unparseable E2E source`
    );
    const visit = node => {
      if (ts.isCallExpression(node) && hasSkipOrDescribe(node.expression)) {
        checked++;
        for (const { phase, local, hosted } of lanes) {
          if (!phases.includes(phase)) continue;
          const m4 = skipPredicate(node, { checker, lane: local });
          const ci = skipPredicate(node, { checker, lane: hosted });
          // A skip already forced on M4 or impossible on CI cannot lose M4 coverage.
          if (m4 === true || ci === false || isDeepStrictEqual(m4, ci)) continue;
          const { line } = source.getLineAndCharacterOfPosition(node.getStart());
          assert.fail(
            `${file}:${line + 1}: hosted MK skip/registration differs from M4 (${phase}): ${node.expression.getText()}`
          );
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  assert.ok(checked > 0, 'the E2E corpus must contain skip/describe calls');
}
