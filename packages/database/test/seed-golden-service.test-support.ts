import assert from 'node:assert/strict';

export function dockerFixture() {
  let metadata: Record<string, unknown>;
  const calls: string[][] = [];
  let created = false;
  let failRun = false;
  let delayDiscovery = 0;
  let failRemove = false;
  let failRemoveBeforeEffect = false;
  let daemonUnavailable = false;
  let marker = '';
  let password = '';
  const recoveries: unknown[] = [];
  let cancel: 'run' | 'exec' | 'rm' | undefined;
  const id = 'a'.repeat(64);
  const image = `sha256:${'b'.repeat(64)}`;
  const create = (args: string[], env?: NodeJS.ProcessEnv) => {
    const label = args[args.indexOf('--label') + 1];
    const [key, value] = label.split('=');
    assert.match(env?.POSTGRES_PASSWORD ?? '', /^[a-f0-9]{48}$/);
    assert.equal(args.includes(env!.POSTGRES_PASSWORD!), false, 'password only through env name');
    assert.ok(args.includes('POSTGRES_PASSWORD'));
    assert.ok(args.includes('1g'));
    created = true;
    marker = args.at(-1)!.split('=')[1];
    password = env!.POSTGRES_PASSWORD!;
    metadata = {
      id,
      name: `/${args[args.indexOf('--name') + 1]}`,
      image,
      reference: args.at(-3),
      running: true,
      labels: { [key]: value },
      ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '54321' }] },
    };
    if (cancel === 'run') process.emit('SIGTERM', 'SIGTERM');
    if (failRun) throw new Error('simulated Docker timeout after side effect');
    return id;
  };
  const remove = () => {
    if (cancel === 'rm') process.emit('SIGTERM', 'SIGTERM');
    if (failRemoveBeforeEffect) {
      failRemoveBeforeEffect = false;
      throw new Error('simulated removal timeout before effect');
    }
    created = false;
    if (failRemove) throw new Error('simulated lost removal response');
    return '';
  };
  const find = () => {
    if (delayDiscovery > 0) {
      delayDiscovery--;
      return '';
    }
    return created ? id : '';
  };
  const invokeSync = (args: string[], env?: NodeJS.ProcessEnv) => {
    calls.push(args);
    if (args[0] === 'context') return 'unix:///var/run/docker.sock';
    if (args[0] === 'image') return image;
    if (args[0] === 'run') return create(args, env);
    if (daemonUnavailable) throw new Error('simulated unavailable daemon');
    if (args[0] === 'inspect') return JSON.stringify(metadata);
    if (args[0] === 'exec') {
      if (cancel === 'exec') process.emit('SIGINT', 'SIGINT');
      return '';
    }
    if (args[0] === 'rm') return remove();
    if (args[0] === 'ps') return find();
    assert.fail(`Unexpected Docker operation ${args[0]}`);
  };
  const invoke = (args: string[], env?: NodeJS.ProcessEnv) => {
    try {
      return Promise.resolve(invokeSync(args, env));
    } catch (error) {
      return Promise.reject(error);
    }
  };
  return {
    invoke,
    failAfterCreate(hiddenScans = 0) {
      failRun = true;
      delayDiscovery = hiddenScans;
    },
    loseRemovalResponse(beforeEffect = false) {
      failRemove = !beforeEffect;
      failRemoveBeforeEffect = beforeEffect;
    },
    loseDaemon() {
      daemonUnavailable = true;
    },
    reportRecovery: (handle: unknown) => recoveries.push(handle),
    recoveries,
    secrets: () => ({ marker, password }),
    exists: () => created,
    cancelBeforeChild(phase: 'run' | 'exec' | 'rm') {
      cancel = phase;
    },
    delay: async () => {},
    calls,
    change: (patch: Record<string, unknown>) => {
      Object.assign(metadata, patch);
    },
  };
}
