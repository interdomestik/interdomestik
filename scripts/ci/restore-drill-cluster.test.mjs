import assert from 'node:assert/strict';
import test from 'node:test';

import { clearDrill, createDrillCluster } from '../release-readiness/restore-drill/cluster.mjs';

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
