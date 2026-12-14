import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { CapacityError, contention } from './contention.mjs';
import { overlaps } from './overlaps.mjs';
import { proofPath } from './paths.mjs';

export const root = resolve(import.meta.dirname, '../../..');
export const canonical = path => relative(root, realpathSync(path));
const digest = text => createHash('sha256').update(text).digest('hex');
const id = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const slots = ['queryClientAdmin', 'queryClientRls'];

export function requireProof(env, run) {
  if (
    env.REQUIRE_RLS_INTEGRATION !== '1' ||
    env.REQUIRE_RLS_POOL_OF_ONE !== '1' ||
    !id.test(run) ||
    env.POOL_PROOF_RUN !== run ||
    !env.POOL_PROOF_DIR
  )
    throw new Error('pool-proof: missing proof envelope');
  if (env.RLS_OVERLAP_PROOF !== undefined) throw new Error('pool-proof: inherited overlap');
}

export function checkClient(client, lane, expected) {
  if (
    typeof client !== 'function' ||
    ['begin', 'unsafe', 'end', 'reserve'].some(k => typeof client[k] !== 'function')
  )
    throw new Error('pool-proof: invalid client ' + lane);
  const max = client.options?.max;
  if (!Number.isSafeInteger(max) || max !== expected)
    throw new Error(
      `pool-proof: ${lane} observed max ${Number.isSafeInteger(max) ? max : 'invalid'}, expected ${expected}`
    );
}

export function checkIdentity(row, login, role, database) {
  if (
    !login ||
    !database ||
    row?.login !== login ||
    row.active !== role ||
    row.database !== database ||
    row.version !== '170012' ||
    row.restricted !== true ||
    row.secure !== true ||
    !Number.isSafeInteger(row.pid) ||
    row.pid <= 0
  )
    throw new Error('pool-proof: restricted identity or PG17.12 posture mismatch');
}

async function session(tx, login, role, database) {
  const [row] = await tx`select current_setting('server_version_num') as version,
    current_database() as database, pg_backend_pid() as pid, current_setting('application_name') as app,
    session_user as login, current_user as active,
    not (r.rolsuper or r.rolbypassrls) as restricted,
    current_setting('row_security') = 'on' and not exists (
      select from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p')
        and (c.relowner = r.oid or (c.relrowsecurity and not row_security_active(c.oid)))
    ) as secure from pg_roles r where r.rolname = current_user`;
  checkIdentity(row, login, role, database);
  return row;
}

function probe(client, login, database, role, rendezvous) {
  if (client.options.user !== login || client.options.database !== database)
    return Promise.reject(new Error('pool-proof: driver identity mismatch'));
  return client.begin(async tx => {
    const raw = await session(tx, login, login, database);
    if (role) {
      if (!/^[a-zA-Z_]\w*$/u.test(role)) throw new Error('pool-proof: invalid role');
      await tx.unsafe('set local role "' + role + '"');
    }
    const effective = await session(tx, login, role || login, database);
    if (effective.pid !== raw.pid) throw new Error('pool-proof: backend changed');
    if (rendezvous) await rendezvous();
    return { ...raw, effective };
  });
}

export function receiptPath(dir, child, start = false) {
  return proofPath(dir, digest(child) + (start ? '.json.start' : '.json'));
}

export function allowance(file, name, cap) {
  const allowed = overlaps[file];
  if (!allowed || name !== allowed[0] || cap !== allowed[1])
    throw new Error('pool-proof: unexpected overlap ' + file);
  return cap;
}

export function install(
  { file, child = file, phase = 'test', run, vehicle = false },
  realm = globalThis
) {
  requireProof(process.env, run);
  const dir = process.env.POOL_PROOF_DIR;
  const identity = { run, child, phase, file, pid: process.pid };
  const target = receiptPath(dir, child);
  if (slots.some(key => key in realm) || realm.__poolProof)
    throw new Error('pool-proof: late installation');
  writeFileSync(receiptPath(dir, child, true), JSON.stringify(identity), {
    flag: 'wx',
    mode: 0o600,
  });
  let registered, pending, declared, expectedLogin, expectedDatabase;
  let closed = false;
  const clients = {};
  const published = new Set();
  const cap = () => declared?.cap ?? 1;
  const write = row =>
    writeFileSync(target, JSON.stringify({ ...identity, ...row }), { flag: 'wx', mode: 0o600 });
  const record = async () => {
    const { queryClientAdmin: admin, queryClientRls: rls } = clients;
    const url = expectedLogin ? null : new URL(process.env.DATABASE_URL_RLS);
    const login = expectedLogin ?? decodeURIComponent(url.username);
    const database = expectedDatabase ?? decodeURIComponent(url.pathname.slice(1));
    const role = process.env.DB_RLS_ROLE?.trim();
    // Hold both raw backends until both identities and roles have been observed.
    let arrivals = 0;
    let release;
    const barrier = new Promise(resolve => {
      release = resolve;
    });
    const together = () => {
      if (++arrivals === 2) release();
      return barrier;
    };
    const [, , runtime, owner, serverAdmin] = await Promise.all([
      contention(admin, declared?.admin ?? cap()),
      contention(rls, cap()),
      probe(rls, login, database, role, vehicle ? together : null),
      vehicle ? probe(admin, login, database, role, together) : null,
      phase === 'server' ? admin.unsafe('select pg_backend_pid() as pid') : null,
    ]).finally(() => release());
    const pair = { admin: admin.options.max, rls: rls.options.max };
    if (
      vehicle &&
      (!owner ||
        owner.pid === runtime.pid ||
        owner.app !== 'vehicle_admin' ||
        runtime.app !== 'vehicle_rls')
    )
      throw new Error('pool-proof: vehicle sessions not independent');
    write({
      pair,
      restricted: true,
      login,
      role: role || login,
      database,
      version: runtime.version,
      overlap: declared?.name ?? null,
      runtime,
      owner,
      adminPid: serverAdmin?.[0]?.pid,
    });
  };
  function publish(slot, value) {
    if (closed) throw new Error('pool-proof: publication after reset');
    requireProof(process.env, run);
    checkClient(value, slot, slot === slots[0] ? (declared?.admin ?? cap()) : cap());
    if ((registered && registered[slot] !== value) || (clients[slot] && clients[slot] !== value))
      throw new Error('pool-proof: unregistered replacement');
    clients[slot] = value;
    published.add(slot);
    if (published.size === 2 && !pending) {
      if (clients.queryClientAdmin === clients.queryClientRls)
        throw new Error('pool-proof: aliased pools');
      pending = record().catch(error => {
        if (error instanceof CapacityError)
          throw new Error('pool-proof: ' + error.message + ' ' + file);
        throw new Error('pool-proof: restricted attestation failed ' + file);
      });
      pending.catch(() => {
        process.exitCode = 1;
      });
    }
  }
  for (const key of slots)
    Object.defineProperty(realm, key, {
      configurable: false,
      get: () => clients[key],
      set(value) {
        publish(key, value);
      },
    });
  const api = {
    overlap(name, size) {
      if (declared || published.size || registered)
        throw new Error('pool-proof: duplicate or late overlap');
      declared = { name, cap: allowance(file, name, size), admin: overlaps[file][2] };
      process.env.DB_MAX_CONNECTIONS = String(size);
      return size;
    },
    inject(admin, rls, login, database) {
      if (closed) throw new Error('pool-proof: publication after reset');
      if (registered || published.size || !login || !database)
        throw new Error('pool-proof: bad registration');
      checkClient(admin, slots[0], declared?.admin ?? cap());
      checkClient(rls, slots[1], cap());
      if (admin === rls) throw new Error('pool-proof: aliased pools');
      expectedLogin = login;
      expectedDatabase = database;
      registered = { queryClientAdmin: admin, queryClientRls: rls };
      Object.assign(clients, registered);
    },
    async ready() {
      if (!pending || published.size !== 2) throw new Error('pool-proof: incomplete publication');
      await pending;
    },
    async reset() {
      closed = true;
      if (pending) await pending;
      for (const key of slots) delete clients[key];
      registered = undefined;
    },
    finish() {
      requireProof(process.env, run);
      if (!published.size && !registered) write({ direct: true });
      else if (published.size !== 2 || !pending)
        throw new Error('pool-proof: incomplete publication');
      return pending;
    },
  };
  Object.defineProperty(realm, '__poolProof', { value: Object.freeze(api) });
  return api;
}

export function validate(dir, expected, application = true) {
  let row;
  try {
    row = JSON.parse(readFileSync(receiptPath(dir, expected.child), 'utf8'));
  } catch {
    throw new Error('pool-proof: missing attestation ' + expected.child);
  }
  const started = JSON.parse(readFileSync(receiptPath(dir, expected.child, true), 'utf8'));
  if (
    !Number.isSafeInteger(row?.pid) ||
    row.pid !== started.pid ||
    Object.entries(expected).some(([key, value]) => started[key] !== value) ||
    Object.entries(expected).some(([key, value]) => row[key] !== value)
  )
    throw new Error('pool-proof: mismatched attestation ' + expected.child);
  const match = overlaps[expected.file];
  if (row.direct && !application && !match) return row;
  if (
    !row.restricted ||
    row.version !== '170012' ||
    row.overlap !== (match?.[0] ?? null) ||
    row.pair?.rls !== (match?.[1] ?? 1) ||
    row.pair?.admin !== (match?.[2] ?? match?.[1] ?? 1)
  )
    throw new Error('pool-proof: invalid pair ' + expected.child);
  checkIdentity(row.runtime, row.login, row.login, row.database);
  checkIdentity(row.runtime.effective, row.login, row.role, row.database);
  if (row.runtime.effective.pid !== row.runtime.pid)
    throw new Error('pool-proof: inconsistent runtime session');
  if (expected.phase !== 'test' && expected.phase !== 'server') {
    checkIdentity(row.owner, row.login, row.login, row.database);
    checkIdentity(row.owner.effective, row.login, row.role, row.database);
    if (row.owner.effective.pid !== row.owner.pid)
      throw new Error('pool-proof: inconsistent vehicle session');
    if (
      row.owner.pid === row.runtime.pid ||
      row.owner.app !== 'vehicle_admin' ||
      row.runtime.app !== 'vehicle_rls'
    )
      throw new Error('pool-proof: invalid vehicle attestation');
  }
  return row;
}
