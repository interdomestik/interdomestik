import assert from 'node:assert/strict';

const runtimeRole = 'interdomestik_runtime_rls';

function isRuntimeGrantee(grantee: string | undefined): boolean {
  return grantee?.toLowerCase() === runtimeRole || grantee === `"${runtimeRole}"`;
}

function grantToIndex(tokens: string[], grantIndex: number): number {
  let index = grantIndex;
  do {
    index++;
  } while (index < tokens.length && !['to', ';'].includes(tokens[index].toLowerCase()));
  return index;
}

function tokenizeSql(sql: string): string[] {
  // Keep quoted identifiers and literals intact, and discard comments.
  return [
    ...sql.matchAll(
      /--[^\r\n]*|\/\*[\s\S]*?\*\/|('(?:[^']|'')*'|"(?:[^"]|"")*"|[\w$\u0080-\u{10ffff}]+|[,;])/gu
    ),
  ].flatMap(([, token]) => (token ? [token] : []));
}

function directlyGrantsToRuntime(tokens: string[]): boolean {
  for (let index = 0; index < tokens.length; index++) {
    if (tokens[index].toLowerCase() !== 'grant') continue;
    index = grantToIndex(tokens, index);
    if (tokens[index]?.toLowerCase() !== 'to') continue;

    do {
      let grantee = tokens[++index];
      if (grantee?.toLowerCase() === 'group') grantee = tokens[++index];
      if (isRuntimeGrantee(grantee)) return true;
    } while (tokens[++index] === ',');
  }
  return false;
}

function fixedExecuteGrantsToRuntime(tokens: string[]): boolean {
  return tokens.some((token, index) => {
    const literal = tokens[index + 1];
    if (token.toLowerCase() !== 'execute' || !literal?.startsWith("'")) return false;
    const command = literal.slice(1, -1).replaceAll("''", "'");
    return directlyGrantsToRuntime(tokenizeSql(command));
  });
}

export function checkRuntimeGrantInventory(sql: string, tag: string): boolean {
  const replacement = sql.match(
    /CREATE OR REPLACE FUNCTION public\.interdomestik_apply_runtime_grants\([\s\S]+?AS (\$\w*\$)[\s\S]+?\1;/iu
  );
  const outside = replacement ? sql.replace(replacement[0], '') : sql;
  const tokens = tokenizeSql(outside);
  assert.ok(
    !directlyGrantsToRuntime(tokens) && !fixedExecuteGrantsToRuntime(tokens),
    `${tag}: direct grant to ${runtimeRole}`
  );
  const reapplies =
    /PERFORM public\.interdomestik_apply_runtime_grants\('interdomestik_runtime_rls'\)/iu.test(
      outside
    );
  if (replacement || reapplies) assert.ok(replacement && reapplies, tag);
  return reapplies;
}
