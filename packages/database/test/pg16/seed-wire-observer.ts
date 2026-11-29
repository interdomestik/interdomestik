import { once } from 'node:events';
import { createConnection, createServer, type Socket } from 'node:net';
import { assertDisposableUrl } from '../../src/disposable-client';

const WRITE = new Set(['insert', 'update', 'delete', 'merge', 'truncate']);
const DESTRUCTIVE = new Set(['delete', 'truncate']);

/** Retain tokens only outside quoted text and comments. Handles nested block comments and dollar quotes. */
function sqlTokens(query: string) {
  const tokens: string[] = [];
  const lexeme =
    /--[^\r\n]*|\/\*|[eE]?'|"(?:[^"]|"")*"|\$(?:[a-zA-Z_][\w]*)?\$|[a-zA-Z_][\w$]*|[();]|\s+|./gy;
  for (let next = lexeme.exec(query); next; next = lexeme.exec(query)) {
    const token = next[0];
    if (token.startsWith('--')) continue;
    if (token === '/*') {
      const delimiters = /\/\*|\*\//g;
      delimiters.lastIndex = lexeme.lastIndex;
      let depth = 1;
      for (let match = delimiters.exec(query); match; match = delimiters.exec(query)) {
        depth += match[0] === '/*' ? 1 : -1;
        if (depth === 0) break;
      }
      lexeme.lastIndex = depth === 0 ? delimiters.lastIndex : query.length;
    } else if (token === "'" || token === "E'" || token === "e'") {
      const escaped = token.length === 2;
      let cursor = lexeme.lastIndex;
      while (cursor < query.length) {
        const character = query[cursor++];
        if (escaped && character === '\\') cursor++;
        if (character === "'" && query[cursor++] !== "'") {
          cursor--;
          break;
        }
      }
      lexeme.lastIndex = cursor;
      tokens.push('value');
    } else if (token.startsWith('$') && token.endsWith('$') && token.length > 1) {
      const end = query.indexOf(token, lexeme.lastIndex);
      lexeme.lastIndex = end < 0 ? query.length : end + token.length;
      tokens.push('value');
    } else if (!/^\s/.test(token)) {
      tokens.push(token.startsWith('"') ? 'identifier' : token.toLowerCase());
    }
  }
  return tokens;
}

export type SeedStatement = {
  text: string;
  sql: readonly string[];
  write: boolean;
  destructive: boolean;
  session: WireSession;
};

export function observedStatements(text: string) {
  const statements: Omit<SeedStatement, 'session'>[] = [];
  let tokens: string[] = [];
  let depth = 0;
  for (const token of [...sqlTokens(text), ';']) {
    if (token === ';' && depth === 0) {
      if (tokens.length > 0) {
        const commands = new Set([tokens[0]]);
        if (tokens[0] === 'with') {
          let level = 0;
          for (const [index, word] of tokens.entries()) {
            if (word === '(') level++;
            if (word === ')') level--;
            if (word === '(' || (word === ')' && level === 0)) commands.add(tokens[index + 1]);
          }
        }
        statements.push({
          text,
          sql: tokens,
          write: [...commands].some(command => WRITE.has(command)),
          destructive: [...commands].some(command => DESTRUCTIVE.has(command)),
        });
      }
      tokens = [];
    } else {
      if (token === '(') depth++;
      if (token === ')') depth--;
      tokens.push(token);
    }
  }
  return statements;
}

type WireSession = { id: number; backendPid?: number };
type WireAction = 'drop' | 'drop-commit-reply' | undefined;
type StatementHook = (statement: SeedStatement) => WireAction | Promise<WireAction>;
type WireFrame = { type?: string; bytes: Buffer; body: Buffer };

/** Reads startup and typed messages without recording startup or authentication payloads. */
async function* frames(socket: Socket, startup = false): AsyncGenerator<WireFrame> {
  let pending: Buffer = Buffer.alloc(0);
  for await (const chunk of socket) {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= (startup ? 4 : 5)) {
      const offset = startup ? 0 : 1;
      const length = offset + pending.readUInt32BE(offset);
      if (length < 4 + offset || length > 16 * 1024 * 1024)
        throw new Error('Invalid seed wire frame');
      if (pending.length < length) break;
      const bytes = pending.subarray(0, length);
      pending = pending.subarray(length);
      yield {
        type: startup ? undefined : String.fromCharCode(bytes[0]),
        bytes,
        body: bytes.subarray(offset + 4),
      };
      startup = false;
    }
  }
}

function readQuery(frame: WireFrame) {
  if (frame.type !== 'Q' && frame.type !== 'P') return;
  const start = frame.type === 'Q' ? 0 : frame.body.indexOf(0) + 1;
  const end = frame.body.indexOf(0, start);
  if (end >= start) return frame.body.toString('utf8', start, end);
}

/** A plaintext loopback relay. It can interrupt a statement or suppress an acknowledged COMMIT. */
export async function observeSeedWire(target: URL, onStatement?: StatementHook) {
  assertDisposableUrl(target.toString());
  if (!['localhost', '127.0.0.1'].includes(target.hostname)) {
    throw new Error('The seed wire observer requires a loopback upstream');
  }
  const statements: SeedStatement[] = [];
  const errors: unknown[] = [];
  const sockets = new Set<Socket>();
  let connectionCount = 0;
  let commitsDropped = 0;

  const server = createServer(client => {
    const upstream = createConnection({ host: target.hostname, port: Number(target.port || 5432) });
    sockets.add(client);
    sockets.add(upstream);
    const session: WireSession = { id: ++connectionCount };
    let dropCommitReply = false;
    let stopped = false;
    const stop = () => {
      stopped = true;
      client.destroy();
      upstream.destroy();
    };
    const failed = (error: unknown) => {
      if (!stopped) errors.push(error);
      stop();
    };

    const frontend = async () => {
      for await (const frame of frames(client, true)) {
        const query = readQuery(frame);
        for (const statement of query === undefined ? [] : observedStatements(query)) {
          const observation = { ...statement, session };
          statements.push(observation);
          const action = await onStatement?.(observation);
          if (action === 'drop') return stop();
          if (action === 'drop-commit-reply') {
            if (statement.sql[0] !== 'commit') throw new Error('Expected a COMMIT statement');
            dropCommitReply = true;
          }
        }
        upstream.write(frame.bytes);
      }
      if (!stopped) upstream.end();
    };
    const backend = async () => {
      for await (const frame of frames(upstream)) {
        if (frame.type === 'K') session.backendPid = frame.body.readInt32BE(0);
        if (dropCommitReply) {
          if (frame.type === 'C' && frame.body.toString('utf8') === 'COMMIT\0') {
            commitsDropped++;
            return stop();
          }
          if (frame.type === 'E') throw new Error('Server refused the expected COMMIT');
        } else {
          client.write(frame.bytes);
        }
      }
      if (!stopped) client.end();
    };
    void frontend().catch(failed);
    void backend().catch(failed);
    client.once('close', () => sockets.delete(client));
    upstream.once('close', () => sockets.delete(upstream));
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Seed observer has no loopback address');
  const url = new URL(target);
  url.hostname = '127.0.0.1';
  url.port = String(address.port);
  url.search = 'sslmode=disable&prepare=false';

  return {
    url,
    statements,
    errors,
    get connectionCount() {
      return connectionCount;
    },
    get commitsDropped() {
      return commitsDropped;
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve()))
      );
    },
  };
}

export type SeedWireObserver = Awaited<ReturnType<typeof observeSeedWire>>;
