import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import {
  clearDrill,
  clearOnce,
  createDrillCluster,
} from '../release-readiness/restore-drill/cluster.mjs';
import {
  confirmAll,
  operatorError,
  tableDigests,
  untilReady,
} from '../release-readiness/restore-drill/database.mjs';

/** A container engine in memory: names are unique, a volume that exists is handed out again. */
function engine({ failPort = false } = {}) {
  const containers = new Map();
  const volumes = new Map();
  let next = 0;
  const after = (args, flag) => args[args.indexOf(flag) + 1];
  const label = args => (args.includes('--label') ? after(args, '--label') : '');
  const pick = (args, all) => {
    const wanted = after(args, '--filter').replace(/^label=/u, '');
    return [...all].filter(([, owner]) => owner === wanted).map(([id]) => id);
  };
  const byName = reference =>
    [...containers].find(([id, { name }]) => id === reference || name === reference)?.[0];
  const commands = {
    run(args) {
      if (args.includes('--rm')) return '';
      const name = after(args, '--name');
      if (byName(name)) throw new Error(`The name ${name} is in use`);
      next += 1;
      containers.set(`id${next}`, { name, owner: label(args) });
      return `id${next}`;
    },
    port: () => (failPort ? '' : '127.0.0.1:45001'),
    ps: args =>
      pick(
        args,
        [...containers].map(([id, { owner }]) => [id, owner])
      ).join('\n'),
    kill: () => '',
    exec: () => '',
    rm: args => containers.delete(byName(args.at(-1))) && '',
    'volume create'(args) {
      const name = args.at(-1);
      if (!volumes.has(name)) volumes.set(name, label(args));
      return name;
    },
    'volume inspect': args => volumes.get(args.at(-1)).split('=')[1] ?? '',
    'volume ls': args => pick(args, volumes).join('\n'),
    'volume rm': args => volumes.delete(args.at(-1)) && '',
  };
  const docker = args => commands[args[0] === 'volume' ? `volume ${args[1]}` : args[0]](args);
  return {
    docker,
    containers,
    volumes,
    names: () => [...containers.values()].map(({ name }) => name),
  };
}

test('a container that already has the name of the drill is left alone', () => {
  const host = engine();
  host.docker(['run', '-d', '--name', 'restore-drill-r1-primary', 'image']);
  const cluster = createDrillCluster('r1', 'fixture', host.docker);
  assert.throws(() => cluster.startPrimary(10), /in use/u);
  cluster.remove();
  assert.deepEqual(host.names(), ['restore-drill-r1-primary']);
  assert.equal(host.volumes.size, 0);
});

test('a volume that already has the name of the drill is neither used nor removed', () => {
  const host = engine();
  host.volumes.set('restore-drill-r1-archive', 'another owner');
  const cluster = createDrillCluster('r1', 'fixture', host.docker);
  assert.throws(() => cluster.startPrimary(10), /not created by this run/u);
  cluster.remove();
  assert.deepEqual([...host.volumes.keys()], ['restore-drill-r1-archive']);
  assert.equal(host.containers.size, 0);
});

test('a run removes everything it created, also after a start that failed', () => {
  const host = engine();
  const cluster = createDrillCluster('r1', 'fixture', host.docker);
  assert.match(cluster.startPrimary(10), /@127\.0\.0\.1:45001\//u);
  cluster.losePrimary();
  assert.deepEqual(host.names(), []);
  assert.equal(host.volumes.has('restore-drill-r1-data'), false);
  cluster.startRestored();
  cluster.remove();
  assert.deepEqual([host.containers.size, host.volumes.size], [0, 0]);

  const failing = engine({ failPort: true });
  const second = createDrillCluster('r2', 'fixture', failing.docker);
  assert.throws(() => second.startPrimary(10), /no loopback port/u);
  second.remove();
  assert.deepEqual([failing.containers.size, failing.volumes.size], [0, 0]);
});

test('one thing that cannot be removed does not leave the others behind', () => {
  const host = engine();
  const cluster = createDrillCluster('r1', 'fixture', args => {
    if (args[0] === 'volume' && args[1] === 'rm' && args.at(-1).endsWith('-data')) {
      throw new Error('volume is busy');
    }
    return host.docker(args);
  });
  cluster.startPrimary(10);
  assert.throws(() => cluster.remove(), /restore-drill-r1-data/u);
  assert.deepEqual([...host.volumes.keys()], ['restore-drill-r1-data']);
  assert.equal(host.containers.size, 0);
});

test('files that cannot be removed do not leave the containers behind, and each error is told', () => {
  const host = engine();
  const cluster = createDrillCluster('r1', 'fixture', host.docker);
  cluster.startPrimary(10);
  const denied = new Error('EACCES: permission denied');
  const refuse = () => {
    throw denied;
  };
  assert.deepEqual(clearDrill(cluster, 'work', refuse), [denied]);
  assert.deepEqual([host.containers.size, host.volumes.size], [0, 0]);

  const busy = new Error('The drill could not remove: a volume');
  const stuck = {
    remove() {
      throw busy;
    },
  };
  assert.deepEqual(clearDrill(stuck, 'work', refuse), [busy, denied]);
  const removed = [];
  assert.deepEqual(
    clearDrill(stuck, 'work', path => removed.push(path)),
    [busy]
  );
  assert.deepEqual(removed, ['work']);
});

test('a start that appears after the first answer of the engine is removed too', () => {
  const host = engine();
  let late = true;
  let label;
  const cluster = createDrillCluster('r1', 'fixture', args => {
    if (args[0] === 'run' && args.includes('-d')) label = args[args.indexOf('--label') + 1];
    const answer = host.docker(args);
    if (args[0] === 'ps' && late) {
      late = false;
      host.docker(['run', '-d', '--name', 'late', '--label', label, 'image']);
    }
    return answer;
  });
  cluster.startPrimary(10);
  cluster.remove();
  assert.deepEqual([host.containers.size, host.volumes.size], [0, 0]);
});

for (const [signal, code] of [
  ['SIGTERM', 143],
  ['SIGINT', 130],
  ['SIGHUP', 129],
]) {
  test(`${signal} removes what this run created, and only that, and ends the run as failed`, () => {
    const host = engine();
    host.docker(['run', '-d', '--name', 'neighbour', '--label', 'restore-drill.owner=x', 'image']);
    const cluster = createDrillCluster('r1', 'fixture', host.docker);
    const exits = [];
    const run = Object.assign(new EventEmitter(), { exit: status => exits.push(status) });
    const clear = clearOnce(() => clearDrill(cluster, 'work', () => {}), run);
    cluster.startPrimary(10);
    run.emit(signal);
    assert.deepEqual(exits, [code]);
    assert.deepEqual([host.names(), host.volumes.size], [['neighbour'], 0]);
    run.emit(signal);
    assert.deepEqual([exits, clear()], [[code], []]);
  });
}

test('the cleanup at the end runs once and keeps what it could not remove', () => {
  const run = Object.assign(new EventEmitter(), { exit: () => assert.fail('no signal came') });
  const busy = new Error('busy');
  let runs = 0;
  const clear = clearOnce(() => {
    runs += 1;
    return [busy];
  }, run);
  assert.deepEqual([clear(), clear(), runs], [[busy], [busy], 1]);
  run.emit('SIGTERM');
  assert.equal(runs, 1);
});

/** A database client in memory that notes when a statement starts and ends. */
function recorder(answer) {
  const events = [];
  const client = async (strings, ...values) => {
    if (!Array.isArray(strings?.raw)) return strings;
    const text = strings.join('?').trim().replaceAll(/\s+/gu, ' ');
    events.push(['start', text, values]);
    await new Promise(done => setImmediate(done));
    events.push(['end', text, values]);
    return answer(text, values);
  };
  const oneAtATime = () => events.every(([kind], index) => kind === (index % 2 ? 'end' : 'start'));
  const started = () => events.filter(([kind]) => kind === 'start');
  return { client, events, oneAtATime, started };
}

test('payments are entered one after the other, and a failed one stops the rest', async () => {
  const payments = ['A', 'B', 'C'].map(reference => ({ reference }));
  const db = recorder((text, [reference]) => (reference === 'B' ? [] : [{ reference }]));
  assert.equal(await confirmAll(db.client, payments), 2);
  assert.equal(db.oneAtATime(), true);
  assert.deepEqual(
    db.started().map(([, , values]) => values[0]),
    ['A', 'B', 'C']
  );
  const failing = recorder((text, [reference]) => {
    if (reference === 'B') throw new Error('refused');
    return [{ reference }];
  });
  await assert.rejects(confirmAll(failing.client, payments), /refused/u);
  assert.equal(failing.started().length, 2);
});

test('the tables are read one after the other, in the order of the list', async () => {
  const tables = ['b', 'a'].map(name => ({ schema: 'public', name }));
  const db = recorder(text => (text.includes('pg_class') ? tables : [{ rows: 1, digest: 'x' }]));
  assert.deepEqual(Object.keys(await tableDigests(db.client)), ['public.b', 'public.a']);
  assert.equal(db.oneAtATime(), true);
  assert.equal(db.started().length, 3);
});

test('the wrong statement is committed before the archive is asked, one question at a time', async () => {
  let asked = 0;
  const db = recorder(text => {
    if (text.includes('pg_stat_archiver')) return [{ shipped: (asked += 1) === 2 }];
    return [{ before: 'before', segment: 'segment' }];
  });
  assert.equal(await operatorError(db.client), 'before');
  assert.equal(db.oneAtATime(), true);
  assert.deepEqual(
    db.started().map(([, text]) => /clock|delete|switch|archiver/u.exec(text)?.[0]),
    ['clock', 'delete', 'switch', 'archiver', 'archiver']
  );
});

test('the server is asked again only after its last answer, until it is out of recovery', async () => {
  const db = recorder(() => [{ recovering: db.started().length < 3 }]);
  await untilReady(task => task(db.client));
  assert.equal(db.oneAtATime(), true);
  assert.equal(db.started().length, 3);
  const late = Date.now() - 121_000;
  const down = new Error('connection refused');
  const refuse = () => Promise.reject(down);
  await assert.rejects(untilReady(refuse, late), down);
  await assert.rejects(
    untilReady(() => Promise.resolve([{ recovering: true }]), late),
    /did not become ready/u
  );
});
