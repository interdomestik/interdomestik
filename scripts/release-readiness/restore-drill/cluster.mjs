// Restore drill: the disposable PostgreSQL containers and volumes of one run. Each gets the run's own
// random label when it is created; only what carries that label is ever used, stopped or removed.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';

const IMAGE =
  'docker.io/library/postgres:17.12@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7';
const DATA = '/var/lib/postgresql/data';
const OWNER = 'restore-drill.owner';
const PORT = /^127\.0\.0\.1:(\d{1,5})$/mu;

export const DATABASE = 'restore_drill';

/** A tool is run from a fixed place, never looked up in PATH; the first place answers if none has it. */
export const installed = (...places) => places.find(place => existsSync(place)) ?? places[0];
const DOCKER = installed('/usr/bin/docker', '/usr/local/bin/docker', '/opt/homebrew/bin/docker');

function runDocker(args, env = {}) {
  return execFileSync(DOCKER, args, {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 300_000,
  }).trim();
}

export function createDrillCluster(runId, password, docker = runDocker) {
  const volume = name => `restore-drill-${runId}-${name}`;
  const mark = randomBytes(16).toString('hex');
  const label = ['--label', `${OWNER}=${mark}`];
  /** Container ids by their short name: an id never means a container of somebody else. */
  const ids = new Map();
  const secret = { POSTGRES_PASSWORD: password };

  function addVolume(name) {
    docker(['volume', 'create', ...label, volume(name)]);
    // Creating a volume that exists hands out the old one, without this run's label.
    const format = `{{index .Labels "${OWNER}"}}`;
    if (docker(['volume', 'inspect', '--format', format, volume(name)]) !== mark) {
      throw new Error(`The volume ${volume(name)} was not created by this run`);
    }
  }

  function start(name, mounts, settings) {
    const id = docker(
      [
        'run',
        '-d',
        '--name',
        volume(name),
        ...label,
        '--memory=2g',
        '-p',
        '127.0.0.1::5432',
        '-e',
        'POSTGRES_PASSWORD',
        '-e',
        `POSTGRES_DB=${DATABASE}`,
        ...mounts.flatMap(([source, target]) => ['-v', `${volume(source)}:${target}`]),
        IMAGE,
        ...settings.flatMap(setting => ['-c', setting]),
      ],
      secret
    );
    ids.set(name, id);
    const port = PORT.exec(docker(['port', id, '5432/tcp']))?.[1];
    if (!port) throw new Error(`${name} has no loopback port`);
    return `postgresql://postgres:${password}@127.0.0.1:${port}/${DATABASE}`;
  }

  /** Runs one shell line in a throwaway container that mounts volumes of this run. */
  function prepare(mounts, line) {
    const flags = mounts.flatMap(([source, target]) => ['-v', `${volume(source)}:${target}`]);
    const shell = ['--user', 'root', '--entrypoint', 'sh'];
    docker(['run', '--rm', ...label, ...shell, ...flags, IMAGE, '-c', line]);
  }

  function removeEach(names, command) {
    return names.filter(name => {
      try {
        docker([...command, name]);
        return false;
      } catch {
        return true;
      }
    });
  }

  const owned = command =>
    docker([...command, '--filter', `label=${OWNER}=${mark}`])
      .split('\n')
      .filter(Boolean);

  const removeOwned = () => [
    ...removeEach(owned(['ps', '-aq', '--no-trunc']), ['rm', '-f']),
    ...removeEach(owned(['volume', 'ls', '-q']), ['volume', 'rm']),
  ];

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
      const backup = ['pg_basebackup', '-D', '/backup/base', '-X', 'none', '-c', 'fast'];
      docker(['exec', '-u', 'postgres', ids.get('primary'), ...backup]);
    },
    /** The incident: the server stops at once and its disk is gone. */
    losePrimary() {
      docker(['kill', ids.get('primary')]);
      docker(['rm', ids.get('primary')]);
      docker(['volume', 'rm', volume('data')]);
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
    /**
     * Asks the engine what carries this run's label, so a half-finished start is found too. It asks
     * twice: a start that was cut off by a signal can still appear after the first answer.
     */
    remove() {
      removeOwned();
      const left = removeOwned();
      if (left.length > 0) throw new Error(`The drill could not remove: ${left.join(', ')}`);
    },
  };
}

/** Removes the containers first, then the files. One failure never skips the other; all are returned. */
export function clearDrill(cluster, work, removeFiles = rmSync) {
  const errors = [];
  for (const step of [
    () => cluster.remove(),
    () => removeFiles(work, { recursive: true, force: true }),
  ]) {
    try {
      step();
    } catch (error) {
      errors.push(error);
    }
  }
  return errors;
}

const STOPS = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };

/**
 * The cleanup of a run, done once: at its end, or as soon as a signal asks the run to stop. A signal
 * ends the run as failed and without a record. Nothing can answer SIGKILL.
 */
export function clearOnce(clear, host = process) {
  let errors;
  const once = () => (errors ??= clear());
  for (const [signal, code] of Object.entries(STOPS)) {
    host.on(signal, () => {
      if (errors) return;
      for (const error of once()) console.error(error);
      console.log(`RESTORE-DRILL FAILED: stopped by ${signal}`);
      host.exit(code);
    });
  }
  return once;
}
