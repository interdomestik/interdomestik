import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import {
  agent,
  branch,
  caseRows,
  contactRows,
  neighbour,
  staff,
  subject,
  tenant,
  type Person,
  type Row,
} from './privacy-rights-case.fixture';

export { caseRows, neighbour, subject, tenant };

/** Made at run time; no text of a credential is in the repository. */
export const passwordHash = randomUUID();

const statements = new URL('../../../docs/runbooks/privacy-rights-statements.md', import.meta.url);

/** The SQL of one block, exactly as the procedure prints it, with the operator's values filled in. */
export function procedureBlock(
  name: string,
  values: Readonly<Record<string, string>> = {}
): string {
  const blocks = readFileSync(statements, 'utf8').matchAll(
    /```sql\n-- block: (\S+)\n([\s\S]*?)```/gu
  );
  for (const [, title, sql] of blocks) {
    if (title !== name) continue;
    return Object.entries(values).reduce(
      (text, [key, value]) => text.replaceAll(`<${key}>`, value.replaceAll("'", "''")),
      sql
    );
  }
  throw new Error(`The procedure has no block ${name}`);
}

async function seedPerson(admin: postgres.Sql, person: Person) {
  const id = (part: string) => `${person.user}-${part}`;
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 86_400_000).toISOString();
  const own = { tenant_id: tenant, user_id: person.user };
  const text = `${person.name} wrote this`;
  const card = { subscription_id: id('sub') };
  const rows: [string, Row][] = [
    [
      'user',
      {
        id: person.user,
        tenant_id: tenant,
        name: person.name,
        email: person.email,
        emailVerified: true,
        role: 'member',
        residence_country: 'MK',
        referral_code: id('code'),
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      'account',
      {
        id: id('account'),
        accountId: person.user,
        providerId: 'credential',
        userId: person.user,
        password: passwordHash,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      'session',
      {
        id: id('session'),
        token: randomUUID(),
        userId: person.user,
        ipAddress: '192.0.2.1',
        expiresAt: later,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      'verification',
      {
        id: id('proof'),
        identifier: `sign-in-otp-${person.email}`,
        value: 'synthetic',
        expiresAt: later,
      },
    ],
    [
      'push_subscriptions',
      { ...own, id: id('push'), endpoint: id('endpoint'), p256dh: 'x', auth: 'x', updated_at: now },
    ],
    ['user_notification_preferences', { ...own, id: id('preferences'), updated_at: now }],
    ['user_locale_preferences', { ...own, locale: 'sq' }],
    [
      'notifications',
      { ...own, id: id('notice'), type: 'claim', title: 'Synthetic', content: text },
    ],
    [
      'notification_preview_restrictions',
      { notification_id: id('notice'), tenant_id: tenant, restricted: true },
    ],
    ['nps_survey_tokens', { ...own, id: id('nps'), dedupe_key: id('nps'), token: id('nps-token') }],
    [
      'nps_survey_responses',
      { ...own, id: id('answer'), token_id: id('nps'), score: 9, comment: text },
    ],
    [
      'engagement_email_sends',
      { ...own, id: id('mail'), template_key: 'welcome', dedupe_key: id('mail'), status: 'sent' },
    ],
    ['email_campaign_logs', { ...own, id: id('campaign'), campaign_id: 'synthetic' }],
    ['automation_logs', { ...own, id: id('automation'), type: 'synthetic' }],
    [
      'free_start_drafts',
      {
        tenant_id: tenant,
        access_tenant_id: tenant,
        owner_user_id: person.user,
        client_request_id: randomUUID(),
        category: 'vehicle',
        summary: text,
        resume_step: 'details',
      },
    ],
    [
      'member_notes',
      {
        id: id('note'),
        tenant_id: tenant,
        member_id: person.user,
        author_id: staff,
        content: text,
      },
    ],
    [
      'member_activities',
      {
        id: id('activity'),
        tenant_id: tenant,
        member_id: person.user,
        agent_id: agent,
        type: 'call',
        subject: text,
      },
    ],
    [
      'agent_clients',
      { id: id('client'), tenant_id: tenant, member_id: person.user, agent_id: agent },
    ],
    ['partner_discount_usage', { ...own, id: id('discount'), partner_name: 'Synthetic partner' }],
    [
      'subscriptions',
      {
        ...own,
        id: id('sub'),
        status: 'canceled',
        plan_id: 'standard',
        provider: 'cash',
        referral_code: id('code'),
      },
    ],
    [
      'membership_cards',
      { ...own, ...card, id: id('card'), card_number: id('number'), qr_code_token: id('qr') },
    ],
    [
      'membership_family_members',
      { ...card, id: id('family'), tenant_id: tenant, name: `Relative of ${person.name}` },
    ],
    [
      'membership_periods',
      {
        tenant_id: tenant,
        member_user_id: person.user,
        id: randomUUID(),
        starts_on: '2025-01-01',
        ends_before: '2026-01-01',
      },
    ],
    [
      'policies',
      { ...own, id: id('policy'), file_url: `pii/tenants/${tenant}/policies/${person.user}/a.pdf` },
    ],
    [
      'documents',
      {
        id: id('document'),
        tenant_id: tenant,
        entity_type: 'member',
        entity_id: person.user,
        file_name: `${person.name}.pdf`,
        mime_type: 'application/pdf',
        file_size: 10,
        storage_path: `pii/tenants/${tenant}/claims/${person.user}/b.pdf`,
        uploaded_by: person.user,
      },
    ],
    [
      'document_access_log',
      {
        id: id('view'),
        tenant_id: tenant,
        document_id: id('document'),
        access_type: 'view',
        accessed_by: person.user,
        ip_address: '192.0.2.1',
      },
    ],
    [
      'support_handoffs',
      {
        id: id('help'),
        tenant_id: tenant,
        member_id: person.user,
        subject: text,
        message: text,
        urgency: 'normal',
        trust_risk: 'low',
        closed_at: now,
        close_reason: text,
        reassign_reason: text,
      },
    ],
    ['service_requests', { ...own, id: id('service'), service_code: 'legal', notes: text }],
    [
      'audit_log',
      {
        id: id('audit'),
        tenant_id: tenant,
        actor_id: person.user,
        actor_role: 'member',
        action: 'synthetic.action',
        entity_type: 'user',
        entity_id: person.user,
      },
    ],
  ];
  await insertRows(admin, [...rows, ...contactRows(person), ...caseRows(person)]);
}

export const insertRows = (
  admin: postgres.Sql | postgres.TransactionSql,
  rows: readonly [string, Row][]
) =>
  runSequentially(rows, async ([table, row]) => {
    await admin`insert into ${admin(table)} ${admin(row as never)}`;
  });

export async function seedPrivacyRights(admin: postgres.Sql) {
  await admin`insert into tenants (id, name, legal_name, country_code)
    values (${tenant}, 'Privacy test', 'Privacy test', 'MK')`;
  await admin`insert into branches (id, tenant_id, name, slug)
    values (${branch}, ${tenant}, 'Privacy test', 'privacy-test')`;
  await runSequentially([staff, agent], async id => {
    await admin`insert into "user" (id, tenant_id, branch_id, role, name, email, "emailVerified", "createdAt", "updatedAt")
      values (${id}, ${tenant}, ${branch}, ${id === staff ? 'staff' : 'agent'}, 'Synthetic', ${id + '@example.invalid'},
        true, now(), now())`;
  });
  await seedPerson(admin, subject);
  await seedPerson(admin, neighbour);
}

/** Every row of the public tables whose content names this person or one of the person's ids. */
export async function rowsNaming(admin: postgres.Sql | postgres.TransactionSql, person: Person) {
  const tables = await admin<{ name: string }[]>`select c.relname as name from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1`;
  const found: Record<string, unknown[]> = {};
  await runSequentially([...tables], async ({ name }) => {
    const rows = await admin<{ row: unknown }[]>`select to_jsonb(t) as row from ${admin(name)} t
      where strpos(to_jsonb(t)::text, ${person.user}) > 0 or strpos(to_jsonb(t)::text, ${person.case}) > 0
        or strpos(to_jsonb(t)::text, ${person.name}) > 0 or strpos(to_jsonb(t)::text, ${'"' + person.email + '"'}) > 0
        or strpos(to_jsonb(t)::text, ${'-otp-' + person.email}) > 0
        or strpos(to_jsonb(t)::text, ${person.phone}) > 0
      order by to_jsonb(t)::text`;
    if (rows.length > 0) found[name] = rows.map(({ row }) => row);
  });
  return found;
}
