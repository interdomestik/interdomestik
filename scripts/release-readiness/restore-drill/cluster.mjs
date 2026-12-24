// Restore drill: the disposable PostgreSQL containers and volumes of one run. Every name carries the
// run id; only things this run created are ever stopped or removed.
import { execFileSync } from 'node:child_process';

const IMAGE =
  'docker.io/library/postgres:17.12@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7';
const DATA = '/var/lib/postgresql/data';
const PORT = /^127\.0\.0\.1:(\d{1,5})$/mu;

export const DATABASE = 'restore_drill';

function docker(args, env = {}) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 300_000,
  }).trim();
}

export function createDrillCluster(runId, password) {
  const volume = name => `restore-drill-${runId}-${name}`;
  const volumes = new Set();
  const containers = new Set();
  const secret = { POSTGRES_PASSWORD: password };

  function addVolume(name) {
    docker(['volume', 'create', volume(name)]);
    volumes.add(volume(name));
  }

  function start(name, mounts, settings) {
    const container = volume(name);
    containers.add(container);
    docker(
      [
        ...['run', '-d', '--name', container, '--memory=2g', '-p', '127.0.0.1::5432'],
        ...['-e', 'POSTGRES_PASSWORD', '-e', `POSTGRES_DB=${DATABASE}`],
        ...mounts.flatMap(([source, target]) => ['-v', `${volume(source)}:${target}`]),
        IMAGE,
        ...settings.flatMap(setting => ['-c', setting]),
      ],
      secret
    );
    const port = PORT.exec(docker(['port', container, '5432/tcp']))?.[1];
    if (!port) throw new Error(`${name} has no loopback port`);
    return `postgresql://postgres:${password}@127.0.0.1:${port}/${DATABASE}`;
  }

  /** Runs one shell line in a throwaway container that mounts volumes of this run. */
  function prepare(mounts, line) {
    const flags = mounts.flatMap(([source, target]) => ['-v', `${volume(source)}:${target}`]);
    docker(['run', '--rm', '--user', 'root', '--entrypoint', 'sh', ...flags, IMAGE, '-c', line]);
  }

  return {
    startPrimary(archiveSeconds) {
      ['data', 'archive', 'backup'].forEach(addVolume);
      const mounts = [
        ['archive', '/archive'],
        ['backup', '/backup'],
      ];
      prepare(mounts, 'chown postgres:postgres /archive /backup');
      return start(
        'primary',
        [['data', DATA], ...mounts],
        [
          'archive_mode=on',
          'archive_command=cp %p /archive/%f.part && mv /archive/%f.part /archive/%f',
          `archive_timeout=${archiveSeconds}`,
        ]
      );
    },
    baseBackup() {
      docker([
        ...['exec', '-u', 'postgres', volume('primary')],
        ...['pg_basebackup', '-D', '/backup/base', '-X', 'none', '-c', 'fast'],
      ]);
    },
    /** The incident: the server stops at once and its disk is gone. */
    losePrimary() {
      docker(['kill', volume('primary')]);
      docker(['rm', volume('primary')]);
      containers.delete(volume('primary'));
      docker(['volume', 'rm', volume('data')]);
      volumes.delete(volume('data'));
    },
    /** Rebuilds a separate server from the backup and the shipped log alone. */
    startRestored(targetTime) {
      addVolume('restored');
      const mounts = [
        ['restored', DATA],
        ['backup', '/backup'],
      ];
      prepare(
        mounts,
        `cp -a /backup/base/. ${DATA}/ && touch ${DATA}/recovery.signal && ` +
          `chown -R postgres:postgres ${DATA} && chmod 700 ${DATA}`
      );
      const target = targetTime
        ? [`recovery_target_time=${targetTime}`, 'recovery_target_action=promote']
        : [];
      return start(
        'restored-server',
        [
          ['restored', DATA],
          ['archive', '/archive'],
        ],
        ['restore_command=cp /archive/%f %p', ...target]
      );
    },
    remove() {
      for (const container of containers) docker(['rm', '-f', container]);
      for (const name of volumes) docker(['volume', 'rm', '-f', name]);
    },
  };
}
