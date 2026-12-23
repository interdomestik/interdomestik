import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  installationCapabilityRoles,
  missingInstallationAdmins,
  rolesJoinedByMigrations,
} from './runtime-grants-installation-roles';

const folder = fileURLToPath(new URL('../drizzle/', import.meta.url));
const journal = readdirSync(folder)
  .filter(name => name.endsWith('.sql'))
  .sort((left, right) => left.localeCompare(right))
  .map(name => readFileSync(`${folder}${name}`, 'utf8'));

test('the repeated-owner fixture provisions ADMIN on every role a migration joins', () => {
  const joined = rolesJoinedByMigrations(journal);
  assert.ok(joined.includes('interdomestik_office_billing_owner'), '0129 joins the Billing owner');
  assert.ok(joined.includes('interdomestik_k1_role_owner'), '0126 and 0129 join the K1 owner');
  assert.deepEqual(missingInstallationAdmins(journal), []);
});

test('a fixture without the Billing owner would replay 0129 into SQLSTATE 42501', () => {
  const withoutOffice = installationCapabilityRoles.filter(
    role => role !== 'interdomestik_office_billing_owner'
  );
  assert.deepEqual(missingInstallationAdmins(journal, withoutOffice), [
    'interdomestik_office_billing_owner',
  ]);
  assert.deepEqual(
    missingInstallationAdmins(
      ['  IF t THEN GRANT interdomestik_new_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;'],
      installationCapabilityRoles
    ),
    ['interdomestik_new_owner']
  );
  // The PostgreSQL 15 branch of 0114 is excluded by name only.
  assert.deepEqual(
    rolesJoinedByMigrations(['GRANT interdomestik_wp12_verifier_pg15 TO CURRENT_USER;']),
    []
  );
});
