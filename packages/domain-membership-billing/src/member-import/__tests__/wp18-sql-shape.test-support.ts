const words = new Set(
  (
    'select insert update delete into from join on as where and or not is values ' +
    'set local current_schema returning order by asc desc limit offset for no key share of ' +
    'with recursive union all distinct group having filter count max coalesce exists between ' +
    'begin read committed commit rollback savepoint release show truncate create alter drop ' +
    'grant revoke comment do table role function schema index constraint view policy trigger ' +
    'database extension type on conflict nothing immediate deferred lock timeout ' +
    'membership_import_assignments membership_import_lists membership_import_rows ' +
    'membership_import_receipts audit_log sponsor_contract_years sponsor_contract_year_seats ' +
    'membership_import_evidence membership_import_decision_revisions user pg_stat_activity ' +
    'public tenants branches member_leads legal_entities membership_plans subscriptions ' +
    'sponsor_terms sponsors sponsor_roster_entries sponsor_term_revisions sponsor_mail_outbox ' +
    'pg_advisory_xact_lock pg_blocking_pids pg_backend_pid operation_lock ' +
    'pg_sleep set_config current_database lock_timeout statement_timeout row_security'
  ).split(' ')
);
const ddl = new Set(['create', 'alter', 'drop', 'grant', 'revoke', 'comment', 'do']);
const ddlObjects = new Set([
  'table',
  'role',
  'function',
  'schema',
  'index',
  'view',
  'policy',
  'trigger',
  'database',
  'extension',
  'type',
]);

// SQL text from unsafe() can contain inline fixture data and passwords. Only emit fixed
// vocabulary and punctuation. Consume quoted text and comments as units before reading words.
const token =
  /\s+|--[^\r\n]*|\/\*|\$(?:[a-z_\u0080-\u{10ffff}][a-z_0-9\u0080-\u{10ffff}]*)?\$|\$[0-9]+|(?:[eE])?'(?:''|\\[\s\S]|[^'\\])*'|"(?:[^"]|"")*"|[a-z_][a-z_0-9$]*|[0-9]+(?:\.[0-9]+)?|[(),.*=<>:+/!-]|[\s\S]/iuy;

function commentEnd(sql: string, start: number) {
  const markers = /\/\*|\*\//gu;
  markers.lastIndex = start;
  let depth = 1;
  for (let match = markers.exec(sql); match; match = markers.exec(sql)) {
    depth += match[0] === '/*' ? 1 : -1;
    if (depth === 0) return markers.lastIndex;
  }
  return sql.length;
}

function skip(sql: string, found: string, next: number) {
  if (found === '/*') return commentEnd(sql, next);
  if (found.startsWith('$') && found.endsWith('$')) {
    const end = sql.indexOf(found, next);
    return end < 0 ? sql.length : end + found.length;
  }
  return next;
}

function label(found: string) {
  const word = found.replace(/^"|"$/gu, '').toLowerCase();
  if (words.has(word)) return word;
  if (/^[(),.*=<>:+/!-]$/u.test(found)) return found;
  return '?';
}

export function sqlShape(sql: string) {
  const parts: string[] = [];
  let offset = 0;
  while (offset < sql.length && parts.length < 96) {
    token.lastIndex = offset;
    const found = token.exec(sql)![0];
    offset = skip(sql, found, token.lastIndex);
    if (found === "'" || found === '"' || found === ';') break;
    if (/^\s|^--|^\/\*/u.test(found)) continue;
    parts.push(label(found));
    if (ddl.has(parts[0]) && parts.length === 2)
      return ddlObjects.has(parts[1]) ? parts.join(' ') : parts[0];
  }
  if (offset < sql.length) parts.push('…');
  return parts.join(' ') || '?';
}
