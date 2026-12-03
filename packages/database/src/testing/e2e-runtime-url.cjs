const { createHmac } = require('node:crypto');

const E2E_RUNTIME_ROLE = 'interdomestik_e2e_runtime';
// Probe suites pass a suffixed role so their adversarial catalog edits never touch the lane role.
const ROLE_PATTERN = /^interdomestik_e2e_runtime(?:_[a-z\d]{1,24})?$/u;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);

/** Errors whose message is safe to print: they never carry SQL text or credentials. */
class RuntimeRoleError extends Error {}

function assertDriverAuthority(value, url, label) {
  const authority = value.slice(value.indexOf('://') + 3).split(/[?/]/)[0];
  const parts = authority.split('@');
  const host = parts.at(-1).split(':')[0];
  if (
    /[#\\\s]/u.test(value) ||
    parts.length > 2 ||
    !/^[a-z\d.-]+$/i.test(host) ||
    host.toLowerCase() !== url.hostname.toLowerCase()
  ) {
    throw new RuntimeRoleError(`${label} has an ambiguous database authority`);
  }
}

function parseLoopbackUrl(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new RuntimeRoleError(`${label} is not a valid database URL`);
  }
  if (!/^postgres(?:ql)?:$/u.test(url.protocol)) {
    throw new RuntimeRoleError(`${label} must be postgres`);
  }
  assertDriverAuthority(value, url, label);
  if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
    throw new RuntimeRoleError(`${label} must target a loopback host`);
  }
  if (url.search) throw new RuntimeRoleError(`${label} must not carry connection options`);
  if (!/^\/[a-z][a-z\d_]{0,62}$/u.test(url.pathname)) {
    throw new RuntimeRoleError(`${label} must name a plain database`);
  }
  return url;
}

// The port the driver uses (PGPORT for a portless URL, read as a number): 05432 is 5432.
function effectivePort(url) {
  const port = url.port || process.env.PGPORT || '5432';
  if (/^\d+$/u.test(port) && port > 0 && port < 65536) return port.replace(/^0+/u, '');
  throw new RuntimeRoleError('PGPORT must be a port number');
}
const databaseTarget = url => `loopback:${effectivePort(url)}${url.pathname}`;

function assertRoleName(role) {
  if (!ROLE_PATTERN.test(role)) throw new RuntimeRoleError('unsupported E2E runtime role name');
  return role;
}

/** Fails before any destructive preparation when the admin URL is not a loopback test DB. */
function assertE2eRuntimeTarget(adminUrl) {
  parseLoopbackUrl(adminUrl, 'E2E admin database URL');
}

/** Returns the runtime URL: the configured override, or the derived per-cluster credential. */
function resolveE2eRuntimeUrl(adminUrl, configuredRuntimeUrl, role = E2E_RUNTIME_ROLE) {
  assertRoleName(role);
  const admin = parseLoopbackUrl(adminUrl, 'E2E admin database URL');
  if (!configuredRuntimeUrl) {
    const runtime = new URL(admin);
    runtime.username = role;
    runtime.password = createHmac('sha256', decodeURIComponent(admin.password))
      // Roles are cluster-wide and hosts loopback: key on the port, so spellings never rotate it.
      .update(`${role}:v2:loopback:${effectivePort(admin)}`)
      .digest('hex');
    return runtime.toString();
  }
  const runtime = parseLoopbackUrl(configuredRuntimeUrl, 'E2E_SERVER_DATABASE_URL_RLS');
  if (decodeURIComponent(runtime.username) !== role) {
    throw new RuntimeRoleError(`E2E_SERVER_DATABASE_URL_RLS must connect as ${role}`);
  }
  if (!/^[\dA-Za-z_-]{16,}$/u.test(decodeURIComponent(runtime.password))) {
    throw new RuntimeRoleError('E2E_SERVER_DATABASE_URL_RLS needs a hex or base64url password');
  }
  if (databaseTarget(runtime) !== databaseTarget(admin)) {
    throw new RuntimeRoleError('E2E_SERVER_DATABASE_URL_RLS must target the admin URL database');
  }
  return runtime.toString();
}

exports.E2E_RUNTIME_ROLE = E2E_RUNTIME_ROLE;
exports.RuntimeRoleError = RuntimeRoleError;
exports.assertE2eRuntimeTarget = assertE2eRuntimeTarget;
exports.resolveE2eRuntimeUrl = resolveE2eRuntimeUrl;
