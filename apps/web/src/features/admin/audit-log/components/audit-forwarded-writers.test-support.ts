import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AuditField, AuditWriterCode } from './audit-writer-inventory.test-support';

const web = 'apps/web/src';
const database = 'packages/database/src';
const billing = 'packages/domain-membership-billing/src';
const auth = 'packages/shared-auth/src';

export function collectForwardedWriters(repo: string, entries: AuditWriterCode[]) {
  for (const [field, file, pattern, format] of finiteSources) {
    const source = readFileSync(join(repo, file), 'utf8');
    for (const match of source.matchAll(pattern)) {
      const capture = match[1];
      const codes = capture?.match(/[\w.]+/g) ?? [];
      for (const code of codes) {
        entries.push({
          field,
          file,
          code: format?.(code) ?? code,
          line: source.slice(0, match.index).split('\n').length,
        });
      }
    }
  }
  for (const entry of readdirSync(join(repo, 'packages/database/drizzle'))) {
    if (entry.endsWith('.sql')) collectSql(repo, 'packages/database/drizzle/' + entry, entries);
  }
}

// Values forwarded from other functions, typed domains and SQL writers.
const finiteSources: readonly [AuditField, string, RegExp, ((code: string) => string)?][] = [
  ['action', web + '/app/api/auth/[...all]/_core.ts', /action: '([\w.]+)',/g],
  [
    'action',
    database + '/anonymous-tenant-audit.ts',
    /ANONYMOUS_AUDIT_ACTIONS = new Set\(\[([\s,'\w.]+)\]/g,
  ],
  [
    'action',
    database + '/case-grant-document-audit.ts',
    /CASE_GRANT_DOCUMENT_ACTIONS = new Set\(\[([\s,'\w.]+)\]/g,
  ],
  [
    'entityType',
    database + '/case-grant-document-audit.ts',
    /CASE_GRANT_DOCUMENT_ENTITY_TYPES = new Set\(\[([\s,'\w.]+)\]/g,
  ],
  ['action', web + '/app/api/documents/document-access-model.ts', /'(document\.\w+)'/g],
  ['action', database + '/domain-event-audit-projection.ts', /event\.eventName !== '([\w.]+)'/g],
  [
    'action',
    'packages/domain-leads/src/activation-invite-outcome.ts',
    /const RESEND_ACTIVATION_INVITE_ACTION = '([\w.]+)'/g,
  ],
  [
    'action',
    'packages/domain-leads/src/cash-decision-state.ts',
    /^ {2}(\w+): '\w+',/gm,
    code => 'VERIFY_PAYMENT_' + code.toUpperCase(),
  ],
  [
    'action',
    'packages/domain-crm/src/tasks/types.ts',
    /CRM_TASK_EVENT_KINDS = \[([\s,'\w]+)\]/g,
    code => 'crm.task.' + code,
  ],
  [
    'action',
    billing + '/member-import/receipts.server.ts',
    /const effect = .*? \? '(\w+)'/g,
    code => 'member_import.' + code,
  ],
  [
    'action',
    billing + '/member-import/protocol.server.ts',
    /choice: z\.literal\('(\w+)'\)/g,
    code => 'member_import.' + code,
  ],
  ['action', billing + '/paddle-webhooks/persist.ts', /action: '(webhook\.\w+)'/g],
  ['action', billing + '/sponsors/audit.ts', /type SponsorAuditAction =([\s|'\w.]+);/g],
  ['action', database + '/scripts/rate-verification-limit.ts', /const receiptAction = '([\w.]+)'/g],
  [
    'entityType',
    database + '/scripts/rate-verification-limit.ts',
    /const receiptEntity = '([\w.]+)'/g,
  ],
  ['entityType', billing + '/pilot-triggers/activations.ts', /source: '(\w+)' as const/g],
  ['entityType', billing + '/pilot-triggers/activations.ts', /source: '(\w+)'[, }]/g],
  ['entityType', billing + '/pilot-triggers/closed-sales.ts', /source: '(\w+)' as const/g],
  [
    'entityType',
    'packages/domain-claims/src/case-access/refused.ts',
    /type CaseSubject =([\s|'\w]+);/g,
  ],
  ['entityType', web + '/lib/pilot-triggers/case-access.ts', /entityType: '(\w+)'/g],
  ['actorRole', auth + '/permissions.ts', /ROLES = \{([\s,'\w:]+)\}/g],
  [
    'actorRole',
    database + '/schema/auth.ts',
    /role: text\('role'\)\.notNull\(\)\.default\('(\w+)'\)/g,
  ],
  [
    'action',
    'packages/database/drizzle/0125_wp08_dormant_payment_facts.sql',
    /PERFORM public\.wp08_cash_audit\([^;]+?, '(membership\.\w+)'/g,
  ],
  [
    'action',
    'packages/database/drizzle/0129_office_registration.sql',
    /p_operation NOT IN \(([\s,'\w]+)\)/g,
    code => 'office_registration.' + code,
  ],
];

const sqlAuditColumns = {
  action: 'action',
  entity_type: 'entityType',
  actor_role: 'actorRole',
} as const;

function* sqlProjection(source: string, start: number) {
  let depth = 0;
  let column = 0;
  const tokens = /'(?:''|[^'])*'|"(?:""|[^"])*"|[(),;]|\bFROM\b/gi;
  tokens.lastIndex = start;
  for (let token = tokens.exec(source); token; token = tokens.exec(source)) {
    const value = token[0];
    if (depth === 0 && [')', ';', 'FROM'].includes(value.toUpperCase())) return;
    if (value === '(') depth += 1;
    if (value === ')') depth -= 1;
    if (depth !== 0) continue;
    if (value === ',') column += 1;
    yield { column, token };
  }
}

function sqlCode(value: string, following: string) {
  if (!/^'[\w.]+(?<!\.)'$/.test(value) || /^\s+THEN\b/i.test(following)) return undefined;
  return value.slice(1, -1);
}

// A VALUES or SELECT projection can contain commas inside calls and quoted strings.
function collectSql(repo: string, file: string, entries: AuditWriterCode[]) {
  const source = readFileSync(join(repo, file), 'utf8');
  const insert = /INSERT INTO (?:public\.)?"?audit_log"?\s*\(([^)]+)\)\s*(VALUES\s*\(|SELECT\s+)/gi;
  for (const match of source.matchAll(insert)) {
    const names = (match[1] ?? '').match(/\w+/g) ?? [];
    for (const { column, token } of sqlProjection(source, match.index + match[0].length)) {
      const field = sqlAuditColumns[names[column] as keyof typeof sqlAuditColumns];
      if (!field) continue;
      const code = sqlCode(token[0], source.slice(token.index + token[0].length));
      if (!code) continue;
      const line = source.slice(0, token.index).split('\n').length;
      entries.push({ field, code, file, line });
    }
  }
}
