// Release readiness: judges the documents that a target gave about itself. Pure: no file, network or
// environment access. Every finding is pass, fail or review; review means a named person decides.

const RUNTIME_LOGIN = 'interdomestik_runtime_rls';
const RUNTIME_LIMITS = [
  'statement_timeout=15s',
  'lock_timeout=5s',
  'idle_in_transaction_session_timeout=15s',
];
const API_ROLES = ['anon', 'authenticated', 'service_role'];
const BUCKETS = ['claim-evidence false 52428800', 'policies false 15000000'];

const list = value => (Array.isArray(value) ? value : null);
const show = values => (values.length > 0 ? values.join(', ') : 'none');

function finding(control, title, status, detail) {
  return { control, title, status, detail };
}

function mustBeEmpty(control, title, values, status = 'fail') {
  const found = list(values);
  if (!found) return finding(control, title, 'fail', 'not in the document');
  return finding(control, title, found.length === 0 ? 'pass' : status, show(found));
}

function mustEqual(control, title, actual, expected) {
  const known = actual !== undefined && actual !== null;
  return finding(
    control,
    title,
    known && String(actual) === String(expected) ? 'pass' : 'fail',
    `found ${known ? actual : 'nothing'}, expected ${expected}`
  );
}

/** The database says which project it is, by the mark that its owner set (readiness-check.md). */
const project = (document, expected) =>
  mustEqual(
    'DB-31',
    'The answer comes from the expected project',
    document.project,
    expected.projectRef
  );

function apiRoles(document) {
  const title = 'The provider API roles hold nothing in the public schema';
  const roles = list(document.apiRoles);
  if (!roles) return finding('DB-02', title, 'fail', 'not in the document');
  const unread = API_ROLES.filter(name => !roles.some(({ role }) => role === name));
  const holding = roles.filter(role => role.schemaUsage !== false || role.relations !== 0);
  const detail = holding.map(
    role => `${role.role}: ${role.relations ?? 'unknown'} tables or views`
  );
  if (unread.length > 0) return finding('DB-02', title, 'fail', `not read: ${show(unread)}`);
  return finding('DB-02', title, holding.length === 0 ? 'pass' : 'fail', show(detail));
}

function runtimeRole(document) {
  const role = document.runtimeRole;
  const title = `${RUNTIME_LOGIN} cannot bypass row security`;
  if (!role) return [finding('DB-06', title, 'fail', 'the role does not exist')];
  const powers = ['superuser', 'bypassRls', 'createRole', 'createDatabase', 'replication'];
  const wrong = powers.filter(power => role[power] !== false);
  if (role.login !== true) wrong.push('no login');
  if (role.owns !== 0) wrong.push(`owns ${role.owns ?? 'unknown'} objects`);
  const memberships = list(role.memberOf);
  if (memberships?.length !== 0) wrong.push(`member of ${show(memberships ?? ['unknown'])}`);
  const settings = new Set(list(role.settings) ?? []);
  const missing = RUNTIME_LIMITS.filter(limit => !settings.has(limit));
  return [
    finding('DB-06', title, wrong.length === 0 ? 'pass' : 'fail', show(wrong)),
    finding(
      'DB-12 to DB-14',
      'The tenant login has its three time limits',
      missing.length === 0 ? 'pass' : 'fail',
      `missing: ${show(missing)}`
    ),
  ];
}

/** `expected` = { projectRef, pilotTenant, migrations, newestMigration, opening }. */
export function evaluateSettings(document, expected) {
  if (document?.kind !== 'target-settings' || document.version !== 1) {
    return [finding('-', 'The document is a target-settings result', 'fail', 'another document')];
  }
  const counts = document.counts ?? {};
  const tenants = list(document.activeTenants) ?? [];
  const findings = [
    project(document, expected),
    finding(
      '-',
      'The reader sees every row',
      document.reader?.seesEveryRow === true ? 'pass' : 'fail',
      'run the query as the owner role'
    ),
    apiRoles(document),
    mustBeEmpty(
      'DB-02',
      'New objects are not granted to the API roles',
      list(document.defaultGrants)?.map(
        grant => `${grant.owner} to ${grant.grantee} (${grant.type})`
      )
    ),
    mustBeEmpty(
      'DB-05',
      'No function with owner rights is open to the API roles or to everyone',
      document.definerFunctionsOpenToApi
    ),
    ...runtimeRole(document),
    mustBeEmpty('DB-08', 'No test role exists', document.testRoles),
    mustBeEmpty(
      'DB-09',
      'Every table has row security and a policy',
      document.tablesWithoutRowSecurity
    ),
    mustBeEmpty(
      'DB-10',
      'Every permissive policy names the tenant setting',
      document.policiesToReview,
      'review'
    ),
    mustBeEmpty(
      'DB-12a',
      'Every view reads with the rights of the caller',
      document.viewsWithOwnerRights
    ),
    mustEqual('DB-24', 'No storage policy exists', counts.storagePolicies, 0),
    mustEqual('DB-23', 'Two private buckets with their limits', document.buckets, BUCKETS),
    mustEqual(
      'DB-27',
      'Every migration of the release is applied',
      counts.migrations,
      expected.migrations
    ),
    mustEqual(
      'DB-27',
      'The newest migration is the one of the release',
      counts.newestMigration,
      expected.newestMigration
    ),
    mustBeEmpty('DB-27', 'No table has a default tenant', document.tenantDefaults),
    mustEqual('DB-32', 'Only the pilot entity is active', show(tenants), expected.pilotTenant),
    mustEqual('Part 8, line 6', 'No test user exists', counts.testUsers, 0),
    mustEqual('DB-04', 'The provider sign-in holds no user', counts.providerUsers, 0),
    mustEqual('DB-21', 'The server offers encrypted connections', document.server?.ssl, 'on'),
    finding(
      'DB-29',
      'The database major version is 17',
      /^17\d{4}$/u.test(String(document.server?.server_version_num)) ? 'pass' : 'fail',
      `found ${document.server?.server_version_num ?? 'nothing'}`
    ),
  ];
  if (expected.opening) {
    findings.push(
      finding(
        'Part 8, line 6',
        'The list of accounts is read by a person',
        'review',
        `${counts.users ?? 'unknown'} users`
      )
    );
  }
  return findings;
}

/** `expected` = { projectRef }. */
export function evaluateTenantReads(document, expected) {
  if (document?.kind !== 'tenant-reads' || document.version !== 1) {
    return [finding('-', 'The document is a tenant-reads result', 'fail', 'another document')];
  }
  // Unread rows are not zero rows: the count is known only when the document holds it.
  const counted =
    document.visible !== null &&
    typeof document.visible === 'object' &&
    !Array.isArray(document.visible);
  const visible = counted ? Object.entries(document.visible) : [];
  const complete = counted && Number.isInteger(document.tables) && document.tables > 0;
  const rows = counted ? show(visible.map(([name, count]) => `${name} ${count}`)) : 'not read';
  const direct = document.login === RUNTIME_LOGIN && document.actsAs === RUNTIME_LOGIN;
  return [
    project(document, expected),
    finding(
      'DB-06',
      'The tenant login itself was used',
      direct ? 'pass' : 'fail',
      `${document.login}`
    ),
    finding(
      'DB-10',
      'No tenant was set during the read',
      document.tenant === null ? 'pass' : 'fail',
      document.tenant === null ? 'none' : 'a tenant was set'
    ),
    finding(
      'DB-10',
      'Without a tenant no table shows a row',
      complete && visible.length === 0 ? 'pass' : 'fail',
      `${document.tables ?? 0} tables read, visible: ${rows}`
    ),
  ];
}

/** `expected` = { release, signInHosts, pilotTenant, projectRef }; the first host is the door. */
export function evaluateStartReport(document, expected) {
  if (document?.kind !== 'startup-settings' || document.version !== 1) {
    return [finding('-', 'The document is a startup-settings report', 'fail', 'another document')];
  }
  const problems = list(document.problems)?.map(({ name, reason }) => `${name} (${reason})`);
  const door = `https://${expected.signInHosts[0]}`;
  const doorTitle = 'The application serves the one door';
  // As a list, never as joined text: one entry that holds several names is another list.
  const hosts = values => JSON.stringify(list(values)?.toSorted());
  return [
    mustEqual(
      'Part 8, line 8',
      'The release class is the expected one',
      document.release,
      expected.release
    ),
    mustBeEmpty('Part 8, line 8', 'Every required setting is present and well formed', problems),
    mustEqual('Part 8, line 13', doorTitle, document.door?.replace(/\/$/u, ''), door),
    mustEqual(
      'Part 8, line 13',
      'Sign-in trusts exactly the hosts of this release',
      hosts(document.signInHosts),
      hosts(expected.signInHosts)
    ),
    mustEqual(
      'Part 8, line 8',
      'The public tenant is the pilot entity',
      document.publicTenant,
      expected.pilotTenant
    ),
    mustEqual('DB-31', 'The project is the expected one', document.projectRef, expected.projectRef),
    mustEqual('DB-06', 'Tenant queries use the tenant login', document.tenantLogin, RUNTIME_LOGIN),
  ];
}

export function verdictOf(findings) {
  if (findings.length === 0 || findings.some(({ status }) => status === 'fail')) return 'FAIL';
  return findings.some(({ status }) => status === 'review') ? 'REVIEW' : 'PASS';
}
