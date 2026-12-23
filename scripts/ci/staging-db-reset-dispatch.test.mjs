import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { Duplex } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { require as loadTs } from 'tsx/cjs/api';
import { checkedPackageExecutable } from '../package-command-runtime.mjs';
import safeCommand from '../security/safe-command.cjs';
import { fixture, hash, target } from './fixtures/staging-db-reset.fixture.mjs';
import { orderedLedgerDigest } from './runtime-attestation/a1-staging-authority.mjs';
import { exactCheckout, executeApprovedReset, withResetBackend } from './staging-db-reset-dispatch.mjs';
import { executeApprovedReadback } from './staging-db-reset-readback.mjs';
import { catalogSha256 } from './staging-db-reset.mjs';

const opensslCandidates = process.platform === 'darwin'
  ? ['/opt/homebrew/bin/openssl', '/usr/local/bin/openssl', '/usr/bin/openssl']
  : ['/usr/bin/openssl', '/bin/openssl', '/usr/local/bin/openssl'];

function certificate(t, subjectAltName, candidates = opensslCandidates) {
  const openssl = safeCommand.resolveTrustedExecutable(candidates, {
    executableName: 'openssl', trustedDirs: safeCommand.trustedExecutableDirs({}),
  });
  if (!openssl) throw Object.assign(new Error('OpenSSL missing from trusted locations'), { code: 'ENOENT' });
  const dir = mkdtempSync(join(tmpdir(), 'a1-reset-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return execFileSync(checkedPackageExecutable(openssl), [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', subjectAltName, '-addext', 'basicConstraints=critical,CA:TRUE',
    '-keyout', join(dir, 'server.key'),
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

test('certificate generation reports ENOENT when no OpenSSL candidate is available', t => {
  assert.throws(() => certificate(t, 'subjectAltName=IP:127.0.0.1', []), { code: 'ENOENT' });
});

function approvedOptions(options, caPem) {
  const head = exactCheckout();
  const { readReleaseJournal } = loadTs(
    '../../packages/database/src/release-migration-journal.ts', import.meta.url
  );
  const folder = fileURLToPath(new URL('../../packages/database/drizzle/', import.meta.url));
  const journal = readReleaseJournal(folder, join(folder, 'contract-phases.json'), {
    candidateRoot: folder, policyRoot: folder,
  });
  const evidence = Object.fromEntries(
    ['tables', 'catalog', 'closure', 'authority', 'preserved', 'data', 'ledger'].map(key => [key, hash(key)])
  );
  const approvedTarget = {
    ...target, caPem, caFingerprint: hash(new X509Certificate(caPem).raw),
  };
  const packet = {
    ...options.packet, head, resetHead: head, targetSha256: catalogSha256(approvedTarget),
    journalSha256: journal.journalSha256, ledgerSha256: orderedLedgerDigest(journal.entries),
    sqlSha256: hash(JSON.stringify(journal.migrations.map(migration => migration.hash))),
    preStateSha256: hash(JSON.stringify(evidence)), preservationSha256: evidence.preserved,
    expiresAt: new Date(Date.now() + 300000).toISOString(),
  };
  const env = {
    ...options.env, GITHUB_SHA: head, GITHUB_WORKFLOW_SHA: head, STAGING_RESET_APPROVED_HEAD: head,
  };
  return { ...options, text: JSON.stringify(packet), target: approvedTarget, env, evidence, now: Date.now };
}

function checkDispatches(environment, expectedWriter, expectedReader) {
  const remote = fixture();
  const head = exactCheckout();
  for (const [script, input, expected] of [
    ['staging-db-reset-dispatch.mjs', remote.writer(), expectedWriter],
    ['staging-db-reset-readback.mjs', remote.reader(), expectedReader],
  ]) {
    const env = { ...input.env, ...environment, TMPDIR: tmpdir(),
      GITHUB_SHA: head, GITHUB_WORKFLOW_SHA: head, STAGING_RESET_APPROVED_HEAD: head };
    for (const key of ['A1_CONTROL_ORIGIN', 'ACTIONS_ID_TOKEN_REQUEST_URL', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN']) {
      delete env[key];
    }
    const cli = spawnSync(process.execPath, [join('scripts/ci', script)], { env, encoding: 'utf8' });
    assert.equal(cli.status, 1);
    assert.equal(cli.stdout, '');
    assert.equal(cli.stderr.trim(), expected, script);
  }
}

test('both real CLI dispatches HOLD without credentials or preloaded TypeScript support', () => {
  checkDispatches({ PATH: process.env.PATH }, 'RESET_MANIFEST_HOLD', 'RESET_READBACK_HOLD');
});

test('both dispatches refuse when PATH has no Git', () => {
  checkDispatches({ PATH: '' }, 'RESET_DISPATCH_REFUSED', 'RESET_DISPATCH_REFUSED');
});

const clt = '/Library/Developer/CommandLineTools/usr/bin';
test('both dispatches use Command Line Tools Git ahead of the stale Xcode shim', {
  skip: process.platform !== 'darwin' || !existsSync(join(clt, 'git')),
}, () => {
  checkDispatches({
    PATH: [clt, '/usr/bin', '/bin'].join(delimiter),
    DEVELOPER_DIR: '/Applications/Xcode-previous.app/Contents/Developer',
  }, 'RESET_MANIFEST_HOLD', 'RESET_READBACK_HOLD');
});

test('both approved entry points validate the real checkout journal before contacting the provider', async t => {
  const remote = fixture();
  const caPem = certificate(t, 'subjectAltName=IP:127.0.0.1');
  // The approved fixture may reach the driver, but it can never open a network socket.
  const connect = t.mock.method(Socket.prototype, 'connect', function () {
    this.destroy(new Error('offline dispatch fixture'));
    return this;
  });
  assert.deepEqual(await executeApprovedReset(approvedOptions(remote.writer(), caPem)), {
    state: 'HOLD', code: 'RESET_EXECUTION_REFUSED',
  });
  assert.deepEqual(remote.calls, ['reserve', 'transition', 'executor-lease', 'revoke-executor']);
  assert.deepEqual(await executeApprovedReadback(approvedOptions(remote.reader(), caPem)), {
    state: 'HOLD', code: 'RESET_READBACK_REFUSED',
  });
  assert.deepEqual(remote.calls.slice(-3), ['reconcile', 'reader-lease', 'revoke-reader']);
  assert.equal(connect.mock.callCount(), 2);
});

function frame(tag, bytes) {
  const header = Buffer.alloc(5);
  header.write(tag, 0, 1);
  header.writeUInt32BE(bytes.length + 4, 1);
  return Buffer.concat([header, bytes]);
}

function processFrames(socket, chunk, queries, ready) {
  for (let offset = 0; offset < chunk.length;) {
    const tag = String.fromCodePoint(chunk[offset]);
    const length = chunk.readUInt32BE(offset + 1);
    const input = chunk.subarray(offset + 5, offset + 1 + length);
    offset += length + 1;
    if (tag === 'P' || tag === 'Q') {
      const sql = input.subarray(tag === 'P' ? input.indexOf(0) + 1 : 0);
      const statement = sql.subarray(0, sql.indexOf(0)).toString().trim();
      if (statement) queries.push(statement);
    }
    if (tag === 'Q' || tag === 'S') {
      const message = tag === 'Q' && input.length === 1 ? frame('I', Buffer.alloc(0)) :
        frame('C', Buffer.from('SELECT 0\0'));
      setImmediate(() => socket.push(Buffer.concat([message, ready])));
    }
  }
}

function postgresTransport(queries) {
  let started = false;
  const ready = frame('Z', Buffer.from('I'));
  const socket = new Duplex({
    read() {},
    final(done) {
      this.destroy();
      done();
    },
    write(chunk, _encoding, done) {
      if (!started) {
        started = true;
        assert.equal(chunk.readUInt32BE(4), 196608);
        setImmediate(() => this.push(Buffer.concat([frame('R', Buffer.alloc(4)), ready])));
      } else {
        processFrames(this, chunk, queries, ready);
      }
      done();
    },
  });
  socket.readyState = 'open';
  return socket;
}

test('protected backend reservation sends no SQL before the session verification callback', { timeout: 10000 }, async () => {
  for (const mode of ['executor', 'reader']) {
    const queries = [];
    await withResetBackend({}, {
      lease: { expiresAt: Date.now() + 30000, password: 'fixture-only', provenanceKeyHex: '4'.repeat(64) },
      packet: {}, target,
    }, mode, options => postgres({
      ...options,
      // TLS is covered separately. The only connection here is the in-memory transport.
      ssl: false,
      socket: () => postgresTransport(queries),
    }), async sql => {
      assert.deepEqual(queries, []);
      await sql.unsafe('SELECT 1').simple();
      assert.deepEqual(queries, ['SELECT 1']);
    });
  }
});

test('the reserved backend refuses new and pending SQL after socket closure', { timeout: 10000 }, async () => {
  for (const mode of ['executor', 'reader']) {
    const queries = [];
    const socket = postgresTransport(queries);
    let opened = 0;
    await withResetBackend({}, {
      lease: { expiresAt: Date.now() + 30000, password: 'fixture-only', provenanceKeyHex: '4'.repeat(64) },
      packet: {}, target,
    }, mode, options => postgres({
      ...options,
      ssl: false,
      socket: () => {
        opened++;
        return socket;
      },
    }), async sql => {
      const pending = sql.unsafe('SELECT 1').simple();
      const closed = once(socket, 'close');
      socket.destroy();
      await closed;
      assert.ok(sql('identifier'));
      await assert.rejects(sql`ROLLBACK`, /A1_RESET_SESSION_REFUSED/u);
      await assert.rejects(pending, /A1_RESET_SESSION_REFUSED/u);
      await assert.rejects(sql.unsafe('SELECT 2'), /A1_RESET_SESSION_REFUSED/u);
    });
    assert.equal(opened, 1);
    assert.deepEqual(queries, []);
  }
});

test('PG17 launcher certificate authenticates the protected fixture TLS server name', t => {
  const launcher = readFileSync(new URL('./staging-db-reset-pg17.sh', import.meta.url), 'utf8');
  const fixtureSource = readFileSync(
    new URL('../../packages/database/test/pg17/a1-reset-protected.fixture.ts', import.meta.url), 'utf8'
  );
  const sessionSource = readFileSync(
    new URL('../../packages/database/src/staging-pg17-reset/session.ts', import.meta.url), 'utf8'
  );
  const san = /-addext '(subjectAltName=[^']+)'/u.exec(launcher)?.[1];
  assert.ok(san);
  const cert = new X509Certificate(certificate(t, san));
  assert.equal(cert.checkIP('127.0.0.1'), '127.0.0.1');
  assert.match(fixtureSource, /assert\.equal\(url\.hostname, '127\.0\.0\.1'\)/u);
  assert.match(fixtureSource, /withProtectedResetSession\([\s\S]+?host: url\.hostname/u);
  assert.match(sessionSource, /ssl: \{ ca, servername: host, rejectUnauthorized: true \}/u);
});
