import { once } from 'node:events';
import { createConnection, createServer, type Socket } from 'node:net';
import { assertDisposableUrl } from '../../src/disposable-client';

const WRITE = new Set(['insert', 'update', 'delete', 'merge', 'truncate']);
const DESTRUCTIVE = new Set(['delete', 'truncate']);

const TOKEN_PATTERNS = [
  /--[^\r\n]*|\/\*/y,
  /[eE]?'|"(?:[^"]|"")*"/y,
  /\$(?:[a-zA-Z_]\w*)?\$/y,
  /[a-zA-Z_][\w$]*|[();]|\s+|./y,
];

function readSqlToken(query: string, cursor: number) {
  for (const pattern of TOKEN_PATTERNS) {
    pattern.lastIndex = cursor;
    const match = pattern.exec(query);
    if (match) return match[0];
  }
}

function blockCommentEnd(query: string, cursor: number) {
  const delimiters = /\/\*|\*\//g;
  delimiters.lastIndex = cursor;
  let depth = 1;
  for (let match = delimiters.exec(query); match; match = delimiters.exec(query)) {
    depth += match[0] === '/*' ? 1 : -1;
    if (depth === 0) return delimiters.lastIndex;
  }
  return query.length;
}

function singleQuoteEnd(query: string, cursor: number, escaped: boolean) {
  while (cursor < query.length) {
    const character = query[cursor++];
    if (escaped && character === '\\') cursor++;
    if (character !== "'") continue;
    if (query[cursor++] !== "'") return cursor - 1;
  }
  return cursor;
}

/** Retain tokens only outside quoted text and comments. Handles nested block comments and dollar quotes. */
function sqlTokens(query: string) {
  const tokens: string[] = [];
  let cursor = 0;
  for (let token = readSqlToken(query, cursor); token; token = readSqlToken(query, cursor)) {
    cursor += token.length;
    if (token.startsWith('--')) continue;
    if (token === '/*') {
      cursor = blockCommentEnd(query, cursor);
    } else if (token.endsWith("'")) {
      cursor = singleQuoteEnd(query, cursor, token.length === 2);
      tokens.push('value');
    } else if (token.startsWith('$') && token.endsWith('$') && token.length > 1) {
      const end = query.indexOf(token, cursor);
      cursor = end < 0 ? query.length : end + token.length;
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

function parenthesisDelta(token: string) {
  if (token === '(') return 1;
  return token === ')' ? -1 : 0;
}

function statementCommands(tokens: readonly string[]) {
  const commands = new Set([tokens[0]]);
  if (tokens[0] !== 'with') return commands;
  let depth = 0;
  for (const [index, token] of tokens.entries()) {
    depth += parenthesisDelta(token);
    if (token === '(' || (token === ')' && depth === 0)) commands.add(tokens[index + 1]);
  }
  return commands;
}

export function observedStatements(text: string) {
  const statements: Omit<SeedStatement, 'session'>[] = [];
  let tokens: string[] = [];
  let depth = 0;
  for (const token of [...sqlTokens(text), ';']) {
    if (token !== ';' || depth !== 0) {
      depth += parenthesisDelta(token);
      tokens.push(token);
      continue;
    }
    if (tokens.length === 0) continue;
    const commands = [...statementCommands(tokens)];
    statements.push({
      text,
      sql: tokens,
      write: commands.some(command => WRITE.has(command)),
      destructive: commands.some(command => DESTRUCTIVE.has(command)),
    });
    tokens = [];
  }
  return statements;
}

type WireSession = { id: number; backendPid?: number };
type WireAction = 'drop' | 'drop-commit-reply' | undefined;
type StatementHook = (statement: SeedStatement) => WireAction | Promise<WireAction>;
type WireFrame = { type?: string; bytes: Buffer; body: Buffer };

function nextFrame(pending: Buffer, startup: boolean): WireFrame | undefined {
  const offset = startup ? 0 : 1;
  const headerLength = offset + 4;
  if (pending.length < headerLength) return;
  const length = offset + pending.readUInt32BE(offset);
  if (length < headerLength || length > 16 * 1024 * 1024)
    throw new Error('Invalid seed wire frame');
  if (pending.length < length) return;
  const bytes = pending.subarray(0, length);
  return {
    type: startup ? undefined : String.fromCodePoint(bytes[0]),
    bytes,
    body: bytes.subarray(headerLength),
  };
}

/** Reads startup and typed messages without recording startup or authentication payloads. */
async function* frames(socket: Socket, startup = false): AsyncGenerator<WireFrame> {
  let pending: Buffer = Buffer.alloc(0);
  for await (const chunk of socket) {
    pending = Buffer.concat([pending, chunk]);
    for (let frame = nextFrame(pending, startup); frame; frame = nextFrame(pending, startup)) {
      pending = pending.subarray(frame.bytes.length);
      yield frame;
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

function frameStatements(frame: WireFrame) {
  const query = readQuery(frame);
  return query === undefined ? [] : observedStatements(query);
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
    // Relay writes individual frames; disable Nagle to avoid delayed-ACK stalls on Linux.
    client.setNoDelay(true);
    upstream.setNoDelay(true);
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

    const applyCommitAction = (action: WireAction, statement: SeedStatement) => {
      if (action !== 'drop-commit-reply') return;
      if (statement.sql[0] !== 'commit') throw new Error('Expected a COMMIT statement');
      dropCommitReply = true;
    };
    const frontend = async () => {
      for await (const frame of frames(client, true)) {
        for (const statement of frameStatements(frame)) {
          const observation = { ...statement, session };
          statements.push(observation);
          const action = await onStatement?.(observation);
          if (action === 'drop') return stop();
          applyCommitAction(action, observation);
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
