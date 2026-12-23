import assert from 'node:assert/strict';
import test from 'node:test';
import postgres from 'postgres';

import {
  classifyOfficeRegistrationError,
  officeRegistrationSqlState,
} from '../src/office-registration-command';

const mailbox = 'synthetic.member@example.invalid';
const collisions = [
  ['public', 'membership_import_rows', 'membership_import_rows_active_alias_uq'],
  ['public', 'user', 'user_email_unique'],
  ['public', 'user', 'user_email_lower_unique'],
] as const;

// The driver assigns every server field to its own error class, so this is what `begin` rejects with.
function driverError(fields: Record<string, string>) {
  const DriverError = postgres.PostgresError as unknown as new (
    fields: Record<string, string>
  ) => Error;
  return new DriverError({
    message: 'duplicate key value violates unique constraint',
    code: '23505',
    detail: `Key (email)=(${mailbox}) already exists.`,
    ...fields,
  });
}

for (const [schema_name, table_name, constraint_name] of collisions) {
  test(`${constraint_name} becomes the neutral identity review`, () => {
    const error = driverError({ schema_name, table_name, constraint_name });
    const neutral = classifyOfficeRegistrationError(error) as Error;
    assert.notEqual(neutral, error);
    assert.equal(neutral.message, 'Office identity review required');
    assert.equal(officeRegistrationSqlState(neutral), 'PO106');
    // Nothing of the driver error travels with it.
    assert.deepEqual(
      Object.getOwnPropertyNames(neutral).filter(name => name !== 'stack' && name !== 'message'),
      []
    );
    assert.ok(!String(neutral.stack).includes(mailbox));
    assert.ok(!String(neutral.stack).includes(constraint_name));
  });
}

const [alias, exact] = collisions.map(([schema_name, table_name, constraint_name]) => ({
  schema_name,
  table_name,
  constraint_name,
}));
for (const [label, fields] of [
  [
    'another constraint of the same table',
    { ...alias, constraint_name: 'membership_import_rows_pkey' },
  ],
  ['another table', { ...exact, table_name: 'account' }],
  ['another schema', { ...exact, schema_name: 'scratch' }],
  ['a constraint paired with the wrong table', { ...alias, table_name: 'user' }],
  ['a padded constraint name', { ...exact, constraint_name: 'user_email_unique ' }],
  ['a missing schema', { table_name: 'user', constraint_name: 'user_email_unique' }],
  ['a missing table', { schema_name: 'public', constraint_name: 'user_email_unique' }],
  ['a missing constraint', { schema_name: 'public', table_name: 'user' }],
  ['no structured field', {}],
  ['a different SQLSTATE on a matching constraint', { ...exact, code: '23P01' }],
] as const) {
  test(`${label} propagates the original error`, () => {
    const error = driverError(fields);
    assert.equal(classifyOfficeRegistrationError(error), error);
    assert.equal(officeRegistrationSqlState(error), 'code' in fields ? '23P01' : '23505');
  });
}

test('an error the driver did not raise is never a collision', () => {
  const lookalike = Object.assign(new Error('lookalike'), { code: '23505', ...exact });
  assert.equal(classifyOfficeRegistrationError(lookalike), lookalike);
  assert.equal(officeRegistrationSqlState(lookalike), undefined);
  assert.equal(classifyOfficeRegistrationError(undefined), undefined);
});
