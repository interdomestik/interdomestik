import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { evaluateExpression } from './cd-workflow-expression.mjs';

const workflow = yaml.load(
  readFileSync(new URL('../../.github/workflows/cd.yml', import.meta.url), 'utf8')
);
const bare = job => {
  const text = workflow.jobs[job].if.trim();
  return text.startsWith('${{') ? text.slice(3, -2).trim() : text;
};
const context = {
  needs: { scope: { result: 'success', outputs: { deploy: 'false', bootstrap: 'false' } } },
  inputs: { target: 'staging' },
  github: { event_name: 'workflow_dispatch', ref: 'refs/heads/main' },
  startsWith: (value, prefix) => value.startsWith(prefix),
  always: () => true,
};

test('the unmutated build-staging condition stays closed for this context', () => {
  assert.equal(evaluateExpression(bare('build-staging'), context), false);
});

test('a literal true appended to a condition opens it (mutation is observable)', () => {
  assert.equal(evaluateExpression(`${bare('build-staging')} || true`, context), true);
  assert.equal(evaluateExpression('false || null || 1', context), 1);
  assert.equal(evaluateExpression('null == null && 7 != 8', context), true);
});

test('a dropped comma in a call is refused, not accepted', () => {
  const expression = bare('build-production').replace(
    "startsWith(github.ref, 'refs/tags/v')",
    "startsWith(github.ref 'refs/tags/v')"
  );
  assert.notEqual(expression, bare('build-production'));
  assert.throws(() => evaluateExpression(expression, context));
});

test('unsupported or malformed constructs throw instead of evaluating', () => {
  for (const expression of [
    'inputs.target ==',
    'inputs.target === 1',
    '(inputs.target == 1',
    'inputs.target == 1)',
    'inputs.target 1',
    'startsWith(github.ref,)',
    'startsWith(github.ref, "x")',
    'unknownFunction()',
    'needs.missing.result == 1',
    'inputs.target <= 1',
    'github.ref()',
    '',
  ]) {
    assert.throws(() => evaluateExpression(expression, context), undefined, expression);
  }
});
