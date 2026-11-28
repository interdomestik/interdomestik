import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const runtimeRole = 'interdomestik_runtime_rls';
const provisioner = 'interdomestik_apply_runtime_grants';
const initialPath = 'packages/database/drizzle/0116_wp15_runtime_grants.sql';
const initialHash = 'e58525a9b7a66ccb2cae0326fc60e46e72dc0d9634fe45f9b5513605b571365c';

// New computed EXECUTE exceptions require Astra review of the exact migration bytes.
const executeExceptions = new Map<string, { sha256: string; reason: string }>();

function skipBlockComment(sql: string, start: number, path: string): number {
  const delimiter = /\/\*|\*\//gu;
  delimiter.lastIndex = start;
  let depth = 1;
  while (depth) {
    const match = delimiter.exec(sql);
    assert.ok(match, `${path}: unterminated block comment`);
    depth += match[0] === '/*' ? 1 : -1;
  }
  return delimiter.lastIndex;
}

// Recognize only the lexemes the inventory needs. Keep data opaque and retain
// punctuation so additional EXECUTE operands cannot disappear during scanning.
function inventoryTokens(sql: string, path: string): string[] {
  const read =
    /\s+|--[^\r\n]*|\/\*|e'(?:[^'\\]|\\.|'')*'|U&"(?:[^"]|"")*"|'(?:[^']|'')*'|"(?:[^"]|"")*"|e'|U&"|\$(?:[a-z_\u0080-\u{10ffff}][\w\u0080-\u{10ffff}]*)?\$|[\w$\u0080-\u{10ffff}]+|>>|./isuy;
  const tokens: string[] = [];
  while (read.lastIndex < sql.length) {
    const [part] = read.exec(sql) ?? [];
    assert.ok(part && !/^(?:e?'|(?:u&)?")$/iu.test(part), `${path}: unterminated quoted value`);
    if (part === '/*') read.lastIndex = skipBlockComment(sql, read.lastIndex, path);
    else if (part.startsWith('$') && part.endsWith('$') && part.length > 1) {
      const close = sql.indexOf(part, read.lastIndex);
      assert.notEqual(close, -1, `${path}: unterminated dollar literal`);
      tokens.push(sql.slice(read.lastIndex - part.length, close + part.length));
      read.lastIndex = close + part.length;
    } else if (!/^\s|^--/u.test(part)) {
      tokens.push(/^[\w$\u0080-\u{10ffff}]+$/u.test(part) ? part.toLowerCase() : part);
    }
  }
  return tokens;
}

function inspectGrantees(tokens: string[], grant: number, path: string) {
  let index = grant + 1;
  while (index < tokens.length && tokens[index] !== 'to') index++;
  if (index === tokens.length) return;

  do {
    let role = tokens[++index];
    if (role === 'group') role = tokens[++index];
    assert.ok(
      role && !/^(?:u&"|current_role$|current_user$|session_user$)/iu.test(role),
      `${path}: unsupported GRANT grantee`
    );
    assert.ok(
      role !== runtimeRole && role !== `"${runtimeRole}"`,
      `${path}: direct grant to ${runtimeRole}`
    );
  } while (tokens[++index] === ',');
}

function readBody(token: string | undefined, path: string): string {
  assert.ok(token, `${path}: missing routine body`);
  if (token.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
  const delimiter = token.match(/^\$[^$]*\$/u)?.[0];
  assert.ok(delimiter, `${path}: unsupported routine body`);
  return token.slice(delimiter.length, -delimiter.length);
}

function routineBody(command: string[], path: string): string | undefined {
  if (command[0] === 'do') {
    const leadingLanguage = command[1] === 'language';
    const options = leadingLanguage ? command.slice(1, 3) : command.slice(2);
    assert.ok(
      command.length === 2 ||
        (command.length === 4 && options[0] === 'language' && options[1] === 'plpgsql'),
      `${path}: unsupported DO language`
    );
    return readBody(command[leadingLanguage ? 3 : 1], path);
  }
  if (command[0] !== 'create') return;
  const kind = command[1] === 'or' ? command[3] : command[1];
  if (kind !== 'function' && kind !== 'procedure') return;

  const body = command.findIndex(
    (token, index) => token === 'as' && /^['$]/u.test(command[index + 1] ?? '')
  );
  const language = command.lastIndexOf('language');
  assert.ok(
    body !== -1 && language !== -1 && ['sql', 'plpgsql'].includes(command[language + 1]),
    `${path}: unsupported routine body or language`
  );
  assert.ok(!/^['$,]/u.test(command[body + 2] ?? ''), `${path}: multiple routine body tokens`);
  return readBody(command[body + 1], path);
}

// SQL privilege names and trigger routine references are static uses of EXECUTE.
function isStaticExecute(command: string[], index: number, bodyStart: number): boolean {
  const operand = command[index + 1];
  if (['on', ','].includes(operand)) {
    return command.slice(0, index).some(word => word === 'grant' || word === 'revoke');
  }
  if (!['function', 'procedure'].includes(operand) || command[bodyStart] !== 'create') return false;
  const kind = command[bodyStart + 1];
  return (
    kind === 'trigger' ||
    (['event', 'constraint'].includes(kind) && command[bodyStart + 2] === 'trigger')
  );
}

function inspectCommand(command: string[], path: string, allowComputed: boolean, depth: number) {
  // PL/pgSQL block markers can precede a static command without a semicolon.
  const bodyStart = command.findIndex(
    (token, index) =>
      (token === 'create' || token === 'do') &&
      (index === 0 || ['begin', 'then', 'else', 'loop', '>>'].includes(command[index - 1]))
  );
  for (const [index, token] of command.entries()) {
    if (token === 'grant') inspectGrantees(command, index, path);
    assert.ok(
      token !== provisioner && token !== `"${provisioner}"`,
      `${path}: unregistered runtime grant provisioner`
    );
    if (token !== 'execute' || isStaticExecute(command, index, bodyStart)) continue;
    const operand = command[index + 1];
    if (operand?.startsWith("'") && index + 2 === command.length) {
      inspectSql(readBody(operand, path), path, false, depth + 1);
    } else {
      assert.ok(allowComputed, `${path}: EXECUTE requires one ordinary SQL string literal`);
    }
  }
  const body = bodyStart === -1 ? undefined : routineBody(command.slice(bodyStart), path);
  if (body !== undefined) inspectSql(body, path, allowComputed, depth + 1);
}

function inspectSql(sql: string, path: string, allowComputed: boolean, depth = 0) {
  assert.ok(depth < 8, `${path}: migration SQL nesting exceeds inventory limit`);
  const tokens = inventoryTokens(sql, path);
  let start = 0;
  while (start < tokens.length) {
    const separator = tokens.indexOf(';', start);
    const end = separator === -1 ? tokens.length : separator;
    inspectCommand(tokens.slice(start, end), path, allowComputed, depth);
    start = end + 1;
  }
}

export function checkRuntimeGrantInventory(sql: string, path: string): boolean {
  const digest = createHash('sha256').update(sql).digest('hex');
  if (path === initialPath) {
    // 0116 is the registered historical provisioner and reapplication.
    assert.equal(digest, initialHash, `${path}: registered provisioner bytes changed`);
    return true;
  }

  const exception = executeExceptions.get(path);
  if (exception) {
    assert.ok(exception.reason.trim(), `${path}: EXECUTE registration requires a review reason`);
    assert.equal(digest, exception.sha256, `${path}: EXECUTE registration bytes changed`);
  }
  inspectSql(sql, path, exception !== undefined);
  return false;
}

export const ordinary = (value: string) => `'${value.replaceAll("'", "''")}'`;
export const wrapped = (command: string) => `DO $block$ BEGIN ${command}; END; $block$;`;
export const runtimeGrant = 'GRANT SELECT ON public.referrals TO interdomestik_runtime_rls';

const granteeLists = [
  'interdomestik_runtime_rls, reader, writer',
  'reader, INTERDOMESTIK_RUNTIME_RLS, writer',
  'reader, writer, interdomestik_runtime_rls',
  '"interdomestik_runtime_rls", reader, writer',
  `"O'Reilly, analyst", /* next role */ GROUP "interdomestik_runtime_rls", writer`,
  'reader, writer, "interdomestik_runtime_rls"',
];

export const unsupportedOperands = [
  "E'SELECT 1'",
  "e'SELECT 1'",
  String.raw`E'\x47RANT SELECT ON public.referrals TO interdomestik_runtime_rls'`,
  String.raw`e'GRANT SELECT ON public.referrals TO \x69nterdomestik_runtime_rls'`,
  '$$SELECT 1$$',
  '$command$SELECT $value$1;$value$$command$',
  "'SELECT ' || '1'",
  "('SELECT 1')",
  "pg_catalog.format('SELECT %L', value)",
  'command_text',
  "'SELECT 1'::text",
  "'SELECT '\n'1'",
];

const fixedSql = `SELECT 1; ${runtimeGrant};`;
const command = `EXECUTE ${ordinary(fixedSql)};`;
const body = `BEGIN ${command} END;`;
export const nestedGrantBodies = [
  `DO LANGUAGE plpgsql ${ordinary(body)};`,
  `DO $outer$ BEGIN DO $inner$${body}$inner$; END; $outer$;`,
  `CREATE OR REPLACE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $routine$${body}$routine$;`,
  `CREATE PROCEDURE p() AS $routine$${body}$routine$ LANGUAGE plpgsql;`,
  `DO $outer$ BEGIN RETURN QUERY EXECUTE ${ordinary(runtimeGrant)}; END; $outer$;`,
];

export const malformedBodies = [
  "DO $outer$ BEGIN EXECUTE 'SELECT 1; END; $outer$;",
  "DO $outer$ BEGIN EXECUTE E'no close; END; $outer$;",
  'DO $outer$ BEGIN EXECUTE $inner$SELECT 1; END; $outer$;',
  'SELECT $outer$unterminated$OUTER$;',
  '/* outer /* inner */',
  `DO LANGUAGE plpgsql 'BEGIN NULL; END;'\n${ordinary(body)};`,
];

let nested = runtimeGrant;
for (let index = 0; index < 8; index++) nested = `DO $d${index}$ BEGIN ${nested}; END; $d${index}$`;
export const deeplyNestedBody = nested;

export const diagnosticSql = `DO $block$ BEGIN
    RAISE NOTICE 'EXECUTE ''${runtimeGrant}''';
    RAISE NOTICE $message$EXECUTE E'${runtimeGrant}';$message$;
    -- EXECUTE '${runtimeGrant}';
    /* outside /* EXECUTE format('something'); */ ${runtimeGrant}; */
    EXECUTE /* comment /* nested */ */ ${ordinary(`SELECT '${runtimeGrant};', $text$${runtimeGrant};$text$`)};
    EXECUTE 'GRANT SELECT ON public.referrals TO reader, "INTERDOMESTIK_RUNTIME_RLS", writer';
    INSERT INTO public.referrals VALUES (1) ON CONFLICT DO NOTHING;
  END; $block$;
  SELECT $command$EXECUTE '${runtimeGrant}';$command$;
  SELECT E'EXECUTE ${runtimeGrant};';
  GRANT EXECUTE ON FUNCTION f() TO reader;
  CREATE TRIGGER report AFTER INSERT ON a FOR EACH STATEMENT EXECUTE FUNCTION f();`;

export function verifyLiteralMatrix(nextPath: string) {
  const directGrant = `${nextPath}: direct grant to interdomestik_runtime_rls`;
  const unsupportedExecute = `${nextPath}: EXECUTE requires one ordinary SQL string literal`;
  const operands = [
    ['ordinary', ordinary, directGrant],
    ['escape E', (sql: string) => `E${ordinary(sql)}`, unsupportedExecute],
    ['escape e', (sql: string) => `e${ordinary(sql)}`, unsupportedExecute],
    ['untagged dollar', (sql: string) => `$$${sql}$$`, unsupportedExecute],
    ['tagged dollar', (sql: string) => `$command$${sql}$command$`, unsupportedExecute],
  ] as const;
  for (const grantees of granteeLists) {
    const sql = `GRANT SELECT ON public.referrals TO ${grantees}`;
    assert.throws(() => checkRuntimeGrantInventory(`${sql};`, nextPath), { message: directGrant });
    for (const [label, operand, message] of operands) {
      assert.throws(
        () => checkRuntimeGrantInventory(wrapped(`EXECUTE ${operand(sql)}`), nextPath),
        { message },
        `${label}: ${grantees}`
      );
    }
  }
}

export function verifyRegisteredProvisioner(sql: string, registeredPath: string, nextPath: string) {
  assert.equal(checkRuntimeGrantInventory(sql, registeredPath), true);
  for (const addition of [runtimeGrant, wrapped(`EXECUTE ${ordinary(runtimeGrant)}`)]) {
    assert.throws(
      () => checkRuntimeGrantInventory(`${sql}\n${addition};`, registeredPath),
      /registered provisioner bytes changed/u
    );
  }
  assert.throws(() => checkRuntimeGrantInventory(sql, nextPath));
  assert.throws(
    () =>
      checkRuntimeGrantInventory(
        "SELECT public.interdomestik_apply_runtime_grants('interdomestik_runtime_rls');",
        nextPath
      ),
    /unregistered runtime grant provisioner/u
  );
}
