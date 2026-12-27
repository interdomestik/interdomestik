# Privacy rights: the statements

> **Rehearsal text. Never use it for a real person.** It was run on synthetic persons only, and nothing here shows that a copy or an erasure is correct or complete. Known limits:
>
> 1. Deleting a row of the person can take a row of somebody else with it, also of another tenant: another person's survey answer goes together with the person's survey token, and no check reports it.
> 2. A file that a row of somebody else still holds can be released for deletion when that row calls the document `[erased]`.
> 3. A membership period that is made longer after block 4 does not stop the erasure, because block 10 does not look at membership periods again.
> 4. Where the database starts transactions as repeatable read by default, block 10 does not see a row that somebody else stored after block 1, and commits.
> 5. The search of block 8 reads the sessions of all tenants, so a name such as `Safari` matches the browser text of another person and forces a rollback that nothing explains.
> 6. The rehearsal stays green when block 7 writes the person's key without the time of erasure, and then the platform would not treat the person as erased.
>
> This list is not complete. A real request goes to the lead and the data protection officer. One tested database command replaces this text before the pilot starts ([pilot entry criteria](../pilot-entry-criteria.md)).

These are the statements of the [privacy rights procedure](privacy-rights-requests.md). Run them only from a step of that procedure. The rehearsal test runs exactly this text on a scratch database, so a change here is a change of the procedure.

Who runs them: the database operator, in one `psql` session as the database owner. Use the version of this file that belongs to the deployed build. Nothing is stored before the `commit` at the end of block 10. The first block stops a login that row security would show only a part of the rows.

## Before block 1: the values and the session

No value of the person is typed into a command or stands in a statement. The five values stand in one file, and block 1 loads that file as data. So they are in no history and in no list of statements that the server keeps. No result is printed on the screen.

1. Open a shell in the restricted folder of the request, on the operator's own computer, and type `umask 077`. Write the file `request.txt` with an editor that keeps no copy, for example `vim -n -i NONE request.txt`. Each value stands on its own line, without quotes:

   ```text
   request_id=number of the request
   tenant_id=tenant
   user_id=account id
   email=e-mail of the account
   case_ids=
   ```

   `case_ids` holds the closed cases that the DPO approved for erasure, separated by commas. It stays empty for a copy, and when the cases are kept.

2. Start the session in the same shell. The name of the service stands in the operator's connection file; the command holds no password.

   ```text
   psql --no-psqlrc --no-readline --output=session.txt --set=HISTFILE=/dev/null --set=VERBOSITY=terse --set=SHOW_CONTEXT=never service=<SERVICE>
   ```

   `--no-readline` switches the history off. Every result goes into `session.txt`, because a file path can hold a name or a number that the person gave to an upload. Only errors come to the screen, and `VERBOSITY=terse` leaves out their detail lines, because these can repeat a stored value.

3. Only on a database that holds nothing but synthetic data, type this line before block 1. Without it the first statement of block 1 raises an error, the transaction is aborted and no later statement runs:

   ```text
   set privacy.synthetic_only = 'yes';
   ```

4. Before block 3 type `\o copy.jsonl`, and after it `\o end.txt`. To read a result, type `\o` with a new file name first, so that the file before it is complete. Never type `\o` alone.
5. When the request is closed, keep what the record needs and delete the rest: `request.txt`, `files.txt`, `session.txt` and every other working copy.

## 1. Open and name the person

An export needs only this block and blocks 2 and 3. The block locks the account, the contacts and the cases that it finds. Nobody can change them until the end of the session, so do not leave a session open, also not for a copy. An error "lock timeout" means that somebody is changing one of them now: type `rollback;` and start again.

```sql
-- block: open
begin;
do $$
begin
  if current_setting('privacy.synthetic_only', true) is distinct from 'yes' then
    raise exception 'STOP: a rehearsal text, this session has not set privacy.synthetic_only';
  end if;
end;
$$;
set local lock_timeout = '5s';
do $$
begin
  if not (select rolsuper or rolbypassrls from pg_roles where rolname = current_user) then
    raise exception 'STOP: this login does not see every row';
  end if;
end;
$$;
create temp table privacy_request (line text) on commit drop;
\copy privacy_request from 'request.txt' with (format csv, delimiter E'\x01', quote E'\x02')
do $$
declare
  names constant text[] := array['request_id', 'tenant_id', 'user_id', 'email', 'case_ids'];
begin
  if (select array_agg(split_part(line, '=', 1) order by array_position(names, split_part(line, '=', 1)))
    from privacy_request where line <> '') is distinct from names then
    raise exception 'STOP: the file with the values does not have its five lines';
  end if;
  perform set_config('privacy.' || split_part(line, '=', 1), btrim(substr(line, strpos(line, '=') + 1)), true)
  from privacy_request where line <> '';
end;
$$;

-- The selections name the tenant, the person and the row. The limits at the top of this page say where
-- a row of another person or tenant is still read or goes too.
-- What a block selects here stays the person's until the end: each row is locked while it is chosen,
-- so nobody can change its owner or its e-mail between two blocks.
create temp table privacy_subject on commit drop as
select u.id as user_id, u.tenant_id, lower(btrim(u.email)) as email, btrim(u.name) as name, u.role
from public."user" u
where u.tenant_id = current_setting('privacy.tenant_id')
  and u.id = current_setting('privacy.user_id')
  and lower(btrim(u.email)) = lower(btrim(current_setting('privacy.email')))
for no key update of u;

do $$
begin
  if btrim(current_setting('privacy.request_id')) = '' then
    raise exception 'STOP: the request has no number';
  end if;
  if (select count(*) from privacy_subject) <> 1 then
    raise exception 'STOP: tenant, account and e-mail do not name one person';
  end if;
  if exists (select from privacy_subject where role not in ('member', 'user')) then
    raise exception 'STOP: a staff or agent account needs its own decision of the DPO';
  end if;
end;
$$;

-- A row that names an account belongs to that account, also when its e-mail is the person's today.
-- The e-mail counts only where the row names no account.
create temp table privacy_lead on commit drop as
select l.id, l.tenant_id, l.first_name, l.last_name, l.phone
from public.member_leads l join privacy_subject p on p.tenant_id = l.tenant_id
where l.converted_user_id = p.user_id
  or (l.converted_user_id is null and lower(btrim(l.email)) = p.email)
for no key update of l;

create temp table privacy_crm_lead on commit drop as
select l.id, l.tenant_id, l.full_name, l.phone
from public.crm_leads l join privacy_subject p on p.tenant_id = l.tenant_id
where lower(btrim(l.email)) = p.email
for no key update of l;

create temp table privacy_other_account on commit drop as
select 'member_leads' as table_name, l.id as row_id
from public.member_leads l join privacy_subject p on p.tenant_id = l.tenant_id
where l.converted_user_id <> p.user_id and lower(btrim(l.email)) = p.email
union all
select 'sponsor_roster_entries', r.id
from public.sponsor_roster_entries r join privacy_subject p on p.tenant_id = r.tenant_id
where r.user_id <> p.user_id and lower(btrim(r.email_normalized)) = p.email
union all
select 'office_registrations', o.id::text
from public.office_registrations o join privacy_subject p on p.tenant_id = o.tenant_id
where o.member_user_id <> p.user_id and lower(btrim(o.member_email)) = p.email;

create temp table privacy_case on commit drop as
select c.id, c.tenant_id, c.claim_number, c.case_lifecycle_state, c.recovery_lifecycle_state,
  coalesce(c.case_lifecycle_state in ('resolved', 'rejected'), false) as is_closed
from public.claim c join privacy_subject p on p.tenant_id = c.tenant_id and p.user_id = c."userId"
for no key update of c;

-- The cases whose folders the view below reads; block 4 narrows them to the approved ones.
create temp table privacy_file_case on commit drop as select tenant_id, id from privacy_case;

-- An upload that was never confirmed has a file and no row.
create or replace temp view privacy_object_without_row as
select o.bucket_id, o.name
from storage.objects o join privacy_subject p on
  -- An uploader's own folder has one level more than the folder of a case, so equal ids stay apart.
  (starts_with(o.name, 'pii/tenants/' || p.tenant_id || '/claims/' || p.user_id || '/') and split_part(o.name, '/', 7) <> '')
  or starts_with(o.name, 'pii/tenants/' || p.tenant_id || '/policies/' || p.user_id || '/')
  or exists (select from privacy_file_case c
    where starts_with(o.name, 'pii/tenants/' || c.tenant_id || '/claims/' || c.id || '/') and split_part(o.name, '/', 7) = '')
where o.bucket_id in ('claim-evidence', 'policies')
  and not exists (select from public.claim_documents d where d.file_path = o.name)
  and not exists (select from public.documents d where d.storage_path = o.name)
  and not exists (select from public.policies d where d.file_url = o.name)
  and not exists (select from public.claim_inbound_upload_decisions d where d.file_path = o.name)
  and not exists (select from public.claim_authorities d where d.evidence_file_path = o.name)
  and not exists (select from public.claim_correspondence_documents d where d.document_file_path = o.name);

select user_id, tenant_id, role, (select count(*) from privacy_other_account) as rows_of_another_account
from privacy_subject;
select id, claim_number, case_lifecycle_state, recovery_lifecycle_state, is_closed
from privacy_case order by id;
```

`rows_of_another_account` counts rows that carry the person's e-mail and belong to another account, because an address can change hands. The statements leave them alone. If the number is not 0, the DPO also compares the rows without an account, which only the e-mail connects (`sales_contact`, `downloads`, `first_contact`, `company_list`), with what is known of the person before anything is given or erased.

## 2. List the files

Each line is one object of a private bucket. `claims` means the evidence bucket, `policies` the policy bucket. This list is for the copy. It also holds files of cases that are kept, so never delete by it; block `files-to-delete` gives the list for an erasure.

```sql
-- block: files
select split_part(f.path, '/', 4) as family, f.path, min(f.case_id) as case_id
from (
  select d.file_path as path, d.claim_id as case_id
  from public.claim_documents d join privacy_case c on (c.tenant_id, c.id) = (d.tenant_id, d.claim_id)
  union
  select d.storage_path, case when d.entity_type = 'claim' then d.entity_id end
  from public.documents d join privacy_subject p on p.tenant_id = d.tenant_id
  where (d.entity_type = 'member' and d.entity_id = p.user_id)
    or (d.entity_type = 'claim' and (d.tenant_id, d.entity_id) in (select tenant_id, id from privacy_case))
    or (d.entity_type = 'policy' and d.entity_id in
      (select o.id from public.policies o where (o.tenant_id, o.user_id) = (p.tenant_id, p.user_id)))
    or (d.entity_type = 'payment_attempt' and (d.tenant_id, d.entity_id) in
      (select a.tenant_id, a.id from public.lead_payment_attempts a where (a.tenant_id, a.lead_id) in (select tenant_id, id from privacy_lead)))
  union
  select o.file_url, null
  from public.policies o join privacy_subject p on (p.tenant_id, p.user_id) = (o.tenant_id, o.user_id)
) f
group by f.path
order by f.path;
```

An upload that was never confirmed has a file and no row. This statement lists such files for the copy. In an erasure block 9 adds them to the list by itself, for the person and the approved cases.

```sql
-- block: files-without-row
select bucket_id, name from privacy_object_without_row order by name;
```

## 3. Export

One line for each part. Passwords, tokens, keys and the identity of staff, agents and other persons are left out. A family member is another person: the copy says that there is one and in which relation, and gives the name only in the person's own entry. End with `rollback;`, because an export changes nothing.

```sql
-- block: export
select part, records from (
  select 1 as n, 'account' as part, jsonb_agg(jsonb_build_object('name', u.name, 'email', u.email,
    'emailVerified', u."emailVerified", 'residenceCountry', u.residence_country, 'memberNumber', u.member_number,
    'marketingOptIn', u.marketing_opt_in, 'consentAt', u.consent_at, 'referralCode', u.referral_code,
    'createdAt', u."createdAt")) as records
  from public."user" u join privacy_subject p on (p.tenant_id, p.user_id) = (u.tenant_id, u.id)
  union all
  select 2, 'sign_in_methods', jsonb_agg(jsonb_build_object('provider', a."providerId", 'createdAt', a."createdAt"))
  from public.account a join privacy_subject p on p.user_id = a."userId"
  union all
  select 3, 'sessions', jsonb_agg(jsonb_build_object('ipAddress', s."ipAddress", 'userAgent', s."userAgent",
    'createdAt', s."createdAt", 'expiresAt', s."expiresAt"))
  from public.session s join privacy_subject p on p.user_id = s."userId"
  union all
  select 4, 'legal_acceptances', jsonb_agg(jsonb_build_object('document', a.document_kind, 'version', a.document_version,
    'language', a.locale, 'acceptedAt', a.accepted_at))
  from public.legal_acceptances a join privacy_subject p on (p.tenant_id, p.user_id) = (a.tenant_id, a.subject_user_id)
  union all
  select 5, 'subscriptions', jsonb_agg(to_jsonb(s) - array['agent_id', 'referred_by_agent_id', 'referred_by_member_id'])
  from public.subscriptions s join privacy_subject p on (p.tenant_id, p.user_id) = (s.tenant_id, s.user_id)
  union all
  select 6, 'membership_periods', jsonb_agg(to_jsonb(m))
  from public.membership_periods m join privacy_subject p on (p.tenant_id, p.user_id) = (m.tenant_id, m.member_user_id)
  union all
  select 7, 'membership_cards', jsonb_agg(to_jsonb(m) - array['qr_code_token'])
  from public.membership_cards m join privacy_subject p on (p.tenant_id, p.user_id) = (m.tenant_id, m.user_id)
  union all
  select 8, 'membership_sales', jsonb_agg(to_jsonb(m) - array['agent_id', 'sold_by', 'voided_by', 'request_hash', 'operation_key'])
  from public.membership_sales m join privacy_subject p on p.tenant_id = m.tenant_id
  where m.member_user_id = p.user_id or (m.member_user_id is null and (m.tenant_id, m.lead_id) in (select tenant_id, id from privacy_lead))
  union all
  select 9, 'membership_payments', jsonb_agg(to_jsonb(y) - array['issuer_id'])
  from public.membership_payments y join public.membership_sales m on (m.tenant_id, m.id) = (y.tenant_id, y.sale_id)
    join privacy_subject p on p.tenant_id = m.tenant_id
  where m.member_user_id = p.user_id or (m.member_user_id is null and (m.tenant_id, m.lead_id) in (select tenant_id, id from privacy_lead))
  union all
  select 10, 'invoices', jsonb_agg(to_jsonb(b) - array['metadata', 'webhook_event_id'])
  from public.billing_invoices b join public.subscriptions s on (s.tenant_id, s.id) = (b.tenant_id, b.subscription_id)
    join privacy_subject p on (p.tenant_id, p.user_id) = (s.tenant_id, s.user_id)
  union all
  select 11, 'renewal_notices', jsonb_agg(jsonb_build_object('periodEnd', r.period_end, 'state', r.state, 'endedAt', r.terminal_at))
  from public.membership_renewal_notices r join privacy_subject p on (p.tenant_id, p.user_id) = (r.tenant_id, r.member_user_id)
  union all
  select 12, 'imported_membership', jsonb_agg(jsonb_build_object('origin', r.origin, 'evidence', r.evidence_class,
    'paidThrough', r.source_paid_through, 'verifiedAt', r.member_verified_at))
  from public.membership_import_rows r join privacy_subject p on (p.tenant_id, p.user_id) = (r.tenant_id, r.member_user_id)
  union all
  select 13, 'office_registration', jsonb_agg(jsonb_build_object('name', o.member_name, 'email', o.member_email, 'state', o.state))
  from public.office_registrations o join privacy_subject p on (p.tenant_id, p.user_id) = (o.tenant_id, o.member_user_id)
  union all
  select 14, 'company_list', jsonb_agg(jsonb_build_object('firstName', r.first_name, 'lastName', r.last_name,
    'email', r.email_normalized, 'addedAt', r.added_at, 'optedOutAt', r.opted_out_at, 'leftCompanyAt', r.left_company_at))
  from public.sponsor_roster_entries r join privacy_subject p on p.tenant_id = r.tenant_id
  where r.user_id = p.user_id or (r.user_id is null and lower(btrim(r.email_normalized)) = p.email)
  union all
  select 15, 'first_contact', jsonb_agg(to_jsonb(l) - array['agent_id', 'consent_captured_by', 'notes'])
  from public.member_leads l where (l.tenant_id, l.id) in (select tenant_id, id from privacy_lead)
  union all
  select 16, 'sales_contact', jsonb_agg(to_jsonb(l) - array['agent_id', 'notes', 'score'])
  from public.crm_leads l where (l.tenant_id, l.id) in (select tenant_id, id from privacy_crm_lead)
  union all
  select 17, 'downloads', jsonb_agg(to_jsonb(d))
  from public.lead_downloads d join privacy_subject p on p.tenant_id = d.tenant_id and lower(btrim(d.email)) = p.email
  union all
  select 18, 'family_members', jsonb_agg(jsonb_build_object('ownEntry', f.user_id is not distinct from p.user_id,
    'name', case when f.user_id = p.user_id then f.name end, 'relationship', f.relationship))
  from public.membership_family_members f join privacy_subject p on p.tenant_id = f.tenant_id
  where f.user_id = p.user_id or f.subscription_id in
    (select s.id from public.subscriptions s where (s.tenant_id, s.user_id) = (p.tenant_id, p.user_id))
  union all
  select 19, 'notification_settings', jsonb_agg(to_jsonb(n))
  from public.user_notification_preferences n join privacy_subject p on (p.tenant_id, p.user_id) = (n.tenant_id, n.user_id)
  union all
  select 20, 'language', jsonb_agg(jsonb_build_object('locale', n.locale))
  from public.user_locale_preferences n join privacy_subject p on (p.tenant_id, p.user_id) = (n.tenant_id, n.user_id)
  union all
  select 21, 'push_devices', jsonb_agg(jsonb_build_object('userAgent', n.user_agent, 'createdAt', n.created_at))
  from public.push_subscriptions n join privacy_subject p on (p.tenant_id, p.user_id) = (n.tenant_id, n.user_id)
  union all
  select 22, 'notifications', jsonb_agg(to_jsonb(n))
  from public.notifications n join privacy_subject p on (p.tenant_id, p.user_id) = (n.tenant_id, n.user_id)
  union all
  select 23, 'survey_answers', jsonb_agg(jsonb_build_object('score', n.score, 'comment', n.comment, 'createdAt', n.created_at))
  from public.nps_survey_responses n join privacy_subject p on (p.tenant_id, p.user_id) = (n.tenant_id, n.user_id)
  union all
  select 24, 'service_emails', jsonb_agg(jsonb_build_object('kind', n.template_key, 'status', n.status, 'sentAt', n.sent_at))
  from public.engagement_email_sends n join privacy_subject p on (p.tenant_id, p.user_id) = (n.tenant_id, n.user_id)
  union all
  select 25, 'campaign_emails', jsonb_agg(jsonb_build_object('campaign', n.campaign_id, 'sentAt', n.sent_at))
  from public.email_campaign_logs n join privacy_subject p on (p.tenant_id, p.user_id) = (n.tenant_id, n.user_id)
  union all
  select 26, 'deliveries', jsonb_agg(jsonb_build_object('kind', n.kind, 'channel', n.channel, 'state', n.state, 'sentAt', n.sent_at))
  from public.notification_deliveries n join privacy_subject p on (p.tenant_id, p.user_id) = (n.tenant_id, n.recipient_user_id)
  union all
  select 27, 'saved_drafts', jsonb_agg(to_jsonb(d))
  from public.free_start_drafts d join privacy_subject p on (p.tenant_id, p.user_id) = (d.tenant_id, d.owner_user_id)
  union all
  select 28, 'cases', jsonb_agg(to_jsonb(c) - array['agent_id', 'staffId', 'assignedById'])
  from public.claim c where (c.tenant_id, c.id) in (select tenant_id, id from privacy_case)
  union all
  select 29, 'case_facts', jsonb_agg(to_jsonb(c) - array['updated_by_staff_id'])
  from public.claim_case_fields c where (c.tenant_id, c.claim_id) in (select tenant_id, id from privacy_case)
  union all
  select 30, 'case_messages', jsonb_agg(jsonb_build_object('case', m.claim_id, 'content', m.content, 'createdAt', m.created_at,
    'from', case when m.sender_id = p.user_id then 'member' else 'office' end))
  from public.claim_messages m join privacy_subject p on p.tenant_id = m.tenant_id
  where (m.tenant_id, m.claim_id) in (select tenant_id, id from privacy_case) and m.is_internal is not true
  union all
  select 31, 'case_history', jsonb_agg(jsonb_build_object('case', h.claim_id, 'from', h.from_status, 'to', h.to_status, 'at', h.created_at))
  from public.claim_stage_history h where (h.tenant_id, h.claim_id) in (select tenant_id, id from privacy_case) and h.is_public
  union all
  select 32, 'case_documents', jsonb_agg(jsonb_build_object('case', d.claim_id, 'name', d.name, 'type', d.file_type, 'size', d.file_size,
    'path', d.file_path))
  from public.claim_documents d where (d.tenant_id, d.claim_id) in (select tenant_id, id from privacy_case)
  union all
  select 33, 'case_requests', jsonb_agg(jsonb_build_object('case', r.claim_id, 'requested', r.requested_information,
    'explanation', r.explanation_for_member, 'dueAt', r.due_at))
  from public.claim_information_requests r where (r.tenant_id, r.claim_id) in (select tenant_id, id from privacy_case)
  union all
  select 34, 'case_authorities', jsonb_agg(jsonb_build_object('case', a.claim_id, 'kind', a.kind, 'scope', a.scope, 'purpose', a.purpose,
    'grantedAt', a.granted_at, 'expiresAt', a.expires_at, 'revokedAt', a.revoked_at))
  from public.claim_authorities a where (a.tenant_id, a.claim_id) in (select tenant_id, id from privacy_case)
  union all
  select 35, 'case_correspondence', jsonb_agg(jsonb_build_object('case', c.claim_id, 'direction', c.direction,
    'organisation', c.party_organisation, 'channel', c.channel, 'at', c.occurred_at, 'body', c.body))
  from public.claim_correspondence c where (c.tenant_id, c.claim_id) in (select tenant_id, id from privacy_case)
  union all
  select 36, 'case_agreements', jsonb_agg(to_jsonb(g) - array['signed_by_user_id', 'accepted_by_id', 'success_fee_resolved_by_id', 'decision_reason'])
  from public.claim_escalation_agreements g where (g.tenant_id, g.claim_id) in (select tenant_id, id from privacy_case)
  union all
  select 37, 'document_reading_consents', jsonb_agg(to_jsonb(k) - array['actor_id'])
  from public.claim_document_ai_extraction_consents k join privacy_subject p on (p.tenant_id, p.user_id) = (k.tenant_id, k.subject_id)
  union all
  select 38, 'policies', jsonb_agg(to_jsonb(o))
  from public.policies o join privacy_subject p on (p.tenant_id, p.user_id) = (o.tenant_id, o.user_id)
  union all
  select 39, 'help_requests', jsonb_agg(jsonb_build_object('subject', h.subject, 'message', h.message, 'status', h.status,
    'answer', h.public_response, 'reply', h.member_reply, 'createdAt', h.created_at))
  from public.support_handoffs h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.member_id)
  union all
  select 40, 'contact_requests', jsonb_agg(jsonb_build_object('outcome', h.outcome, 'createdAt', h.created_at))
  from public.office_agent_contact_requests h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.member_id)
  union all
  select 41, 'service_requests', jsonb_agg(jsonb_build_object('service', h.service_code, 'status', h.status, 'requestedAt', h.requested_at))
  from public.service_requests h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.user_id)
  union all
  select 42, 'services_used', jsonb_agg(jsonb_build_object('service', h.service_code, 'usedAt', h.used_at))
  from public.service_usage h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.user_id)
  union all
  select 43, 'partner_discounts', jsonb_agg(jsonb_build_object('partner', h.partner_name, 'usedAt', h.used_at))
  from public.partner_discount_usage h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.user_id)
  union all
  select 44, 'referrals', jsonb_agg(jsonb_build_object('role', case when h.referrer_id = p.user_id then 'referrer' else 'referred' end,
    'status', h.status, 'createdAt', h.created_at))
  from public.referrals h join privacy_subject p on p.tenant_id = h.tenant_id and p.user_id in (h.referrer_id, h.referred_id)
  union all
  select 45, 'referral_rewards', jsonb_agg(jsonb_build_object('status', h.status, 'cents', h.reward_cents, 'currency', h.currency_code))
  from public.member_referral_rewards h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.referrer_member_id)
  union all
  select 46, 'document_views', jsonb_agg(jsonb_build_object('access', h.access_type, 'at', h.accessed_at, 'ipAddress', h.ip_address))
  from public.document_access_log h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.accessed_by)
  union all
  select 47, 'own_actions', jsonb_agg(jsonb_build_object('action', h.action, 'at', h.created_at,
    'reason', case when h.action = 'privacy.data_deletion_requested' then h.metadata ->> 'reason' end,
    'ipAddress', coalesce(h.metadata ->> 'ipAddress', h.metadata ->> 'ip'), 'userAgent', h.metadata ->> 'userAgent'))
  from public.audit_log h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.actor_id)
  union all
  select 48, 'notes_for_review', jsonb_agg(jsonb_build_object('type', h.type, 'content', h.content, 'createdAt', h.created_at))
  from public.member_notes h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.member_id)
  union all
  select 49, 'activities_for_review', jsonb_agg(jsonb_build_object('type', h.type, 'subject', h.subject, 'description', h.description))
  from public.member_activities h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.member_id)
  union all
  select 50, 'documents', jsonb_agg(jsonb_build_object('name', h.file_name, 'type', h.mime_type, 'size', h.file_size, 'path', h.storage_path))
  from public.documents h join privacy_subject p on p.tenant_id = h.tenant_id
  where h.deleted_at is null and ((h.entity_type = 'member' and h.entity_id = p.user_id)
    or (h.entity_type = 'claim' and (h.tenant_id, h.entity_id) in (select tenant_id, id from privacy_case))
    or (h.entity_type = 'policy' and h.entity_id in
      (select o.id from public.policies o where (o.tenant_id, o.user_id) = (p.tenant_id, p.user_id)))
    or (h.entity_type = 'payment_attempt' and (h.tenant_id, h.entity_id) in
      (select a.tenant_id, a.id from public.lead_payment_attempts a where (a.tenant_id, a.lead_id) in (select tenant_id, id from privacy_lead))))
  union all
  select 51, 'first_payments', jsonb_agg(jsonb_build_object('method', h.method, 'status', h.status, 'amount', h.amount, 'currency', h.currency))
  from public.lead_payment_attempts h where (h.tenant_id, h.lead_id) in (select tenant_id, id from privacy_lead)
  union all
  select 52, 'help_reasons_for_review', jsonb_agg(jsonb_build_object('closed', h.close_reason, 'reassigned', h.reassign_reason))
  from public.support_handoffs h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.member_id)
  where coalesce(h.close_reason, h.reassign_reason) is not null
  union all
  select 53, 'contact_notes_for_review', jsonb_agg(note)
  from (
    select l.notes as note from public.member_leads l where (l.tenant_id, l.id) in (select tenant_id, id from privacy_lead)
    union all select l.notes from public.crm_leads l where (l.tenant_id, l.id) in (select tenant_id, id from privacy_crm_lead)
    union all select a.verification_note from public.lead_payment_attempts a where (a.tenant_id, a.lead_id) in (select tenant_id, id from privacy_lead)
  ) notes where note is not null
) export
where records is not null
order by n;
```

## 4. Checks that stop an erasure

The block first locks the account, its cases, subscriptions and help requests, but no membership period. Until the end of the session nobody can add a case or a help request for this person; the person's own screens wait or fail, so do not leave the session open.

```sql
-- block: stop
create temp table privacy_approved_case on commit drop as
select p.tenant_id, btrim(value) as id
from privacy_subject p, unnest(string_to_array(current_setting('privacy.case_ids'), ',')) value
where btrim(value) <> '';

do $$
begin
  perform from public."user" u join privacy_subject p on (p.tenant_id, p.user_id) = (u.tenant_id, u.id) for update of u;
  perform from public.claim c join privacy_subject p on (p.tenant_id, p.user_id) = (c.tenant_id, c."userId") for update of c;
  perform from public.subscriptions s join privacy_subject p on (p.tenant_id, p.user_id) = (s.tenant_id, s.user_id) for update of s;
  perform from public.support_handoffs h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.member_id) for update of h;

  if exists (select from privacy_subject p where public.member_sign_in_closed(p.user_id)) then
    raise exception 'STOP: the office registered this person; the database refuses to change the e-mail behind the sign-in block';
  end if;
  if exists (select from public.claim c join privacy_subject p on (p.tenant_id, p.user_id) = (c.tenant_id, c."userId")
    where not exists (select from privacy_case k where (k.tenant_id, k.id) = (c.tenant_id, c.id) and k.case_lifecycle_state is not distinct from c.case_lifecycle_state)) then
    raise exception 'STOP: a case of the person changed; start again with block 1';
  end if;
  if exists (select from privacy_approved_case a where not exists
    (select from privacy_case c where (c.tenant_id, c.id) = (a.tenant_id, a.id) and c.is_closed)) then
    raise exception 'STOP: an approved case is not a closed case of this person';
  end if;
  if exists (select from privacy_case where not is_closed) then
    raise exception 'STOP: the person has an open case';
  end if;
  if exists (select from public.subscriptions s join privacy_subject p on (p.tenant_id, p.user_id) = (s.tenant_id, s.user_id)
    where s.status in ('active', 'trialing', 'past_due', 'paused')) then
    raise exception 'STOP: the membership has not ended';
  end if;
  if exists (select from public.membership_periods m join privacy_subject p on (p.tenant_id, p.user_id) = (m.tenant_id, m.member_user_id)
    where m.ends_before > (now() at time zone 'Europe/Skopje')::date) then
    raise exception 'STOP: a membership period still runs or lies ahead';
  end if;
  if exists (select from public.support_handoffs h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.member_id)
    where h.closed_at is null) then
    raise exception 'STOP: a help request is still open';
  end if;
  if exists (select from public.ai_runs r join privacy_subject p on (p.tenant_id, p.user_id) = (r.tenant_id, r.requested_by)) then
    raise exception 'STOP: automatic document reading has stored data; it is not part of this procedure';
  end if;
end;
$$;

delete from privacy_file_case c where not exists
  (select from privacy_approved_case a where (a.tenant_id, a.id) = (c.tenant_id, c.id));

-- The files that the person's rows name now. Block 9 decides which of them go.
create temp table privacy_file on commit drop as
select d.file_path as path, d.claim_id as case_id
from public.claim_documents d where (d.tenant_id, d.claim_id) in (select tenant_id, id from privacy_approved_case)
union
select d.storage_path, case when d.entity_type = 'claim' then d.entity_id end
from public.documents d join privacy_subject p on p.tenant_id = d.tenant_id
where (d.entity_type = 'member' and d.entity_id = p.user_id)
  or (d.entity_type = 'claim' and (d.tenant_id, d.entity_id) in (select tenant_id, id from privacy_approved_case))
  or (d.entity_type = 'policy' and d.entity_id in
    (select o.id from public.policies o where (o.tenant_id, o.user_id) = (p.tenant_id, p.user_id)))
union
select o.file_url, null
from public.policies o join privacy_subject p on (p.tenant_id, p.user_id) = (o.tenant_id, o.user_id);

create temp table privacy_policy on commit drop as
select o.tenant_id, o.id from public.policies o join privacy_subject p on (p.tenant_id, p.user_id) = (o.tenant_id, o.user_id);
```

## 5. Erase the account

```sql
-- block: erase-account
delete from public.session s using privacy_subject p where s."userId" = p.user_id;
delete from public.account a using privacy_subject p where a."userId" = p.user_id;
delete from public.verification v using privacy_subject p
where lower(v.identifier) in ('sign-in-otp-' || p.email, 'email-verification-otp-' || p.email, 'forget-password-otp-' || p.email)
  or starts_with(v.identifier, 'change-email-otp-' || p.user_id || ':') or starts_with(v.identifier, 'ida-ui03b:' || p.user_id || ':')
  or v.value = p.user_id or strpos(v.value, '"userId":"' || p.user_id || '"') > 0;
delete from public.push_subscriptions t using privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.user_notification_preferences t using privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.user_locale_preferences t using privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.notification_preview_restrictions r using public.notifications t, privacy_subject p
where (r.tenant_id, r.notification_id) = (t.tenant_id, t.id) and (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.notifications t using privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.nps_survey_responses t using privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.nps_survey_tokens t using privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.engagement_email_sends t using privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.email_campaign_logs t using privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.automation_logs t using privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.free_start_drafts t using privacy_subject p where (t.tenant_id, t.owner_user_id) = (p.tenant_id, p.user_id);
delete from public.member_notes t using privacy_subject p where (t.tenant_id, t.member_id) = (p.tenant_id, p.user_id);
delete from public.member_activities t using privacy_subject p where (t.tenant_id, t.member_id) = (p.tenant_id, p.user_id);
delete from public.agent_clients t using privacy_subject p where (t.tenant_id, t.member_id) = (p.tenant_id, p.user_id);
delete from public.partner_discount_usage t using privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.membership_cards t using privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.membership_family_members t using privacy_subject p
where t.tenant_id = p.tenant_id and (t.user_id = p.user_id or (t.user_id is null and t.subscription_id in
  (select s.id from public.subscriptions s where (s.tenant_id, s.user_id) = (p.tenant_id, p.user_id))));
update public.documents t set file_name = '[erased]', description = null, deleted_at = coalesce(t.deleted_at, now())
from privacy_subject p where t.tenant_id = p.tenant_id and ((t.entity_type = 'member' and t.entity_id = p.user_id)
  or (t.entity_type = 'policy' and t.entity_id in
    (select o.id from public.policies o where (o.tenant_id, o.user_id) = (p.tenant_id, p.user_id))));
update public.documents t set file_name = '[erased]', description = null
where t.entity_type = 'payment_attempt' and (t.tenant_id, t.entity_id) in
  (select a.tenant_id, a.id from public.lead_payment_attempts a where (a.tenant_id, a.lead_id) in (select tenant_id, id from privacy_lead));
delete from public.policies t using privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
delete from public.lead_downloads t using privacy_subject p where t.tenant_id = p.tenant_id and lower(btrim(t.email)) = p.email;

update public.document_access_log t set ip_address = null, user_agent = null
from privacy_subject p where (t.tenant_id, t.accessed_by) = (p.tenant_id, p.user_id);
update public.support_handoffs t set subject = '[erased]', message = '[erased]',
  public_response = case when t.public_response is null then null else '[erased]' end,
  member_reply = case when t.member_reply is null then null else '[erased]' end,
  close_reason = null, reassign_reason = null
from privacy_subject p where (t.tenant_id, t.member_id) = (p.tenant_id, p.user_id);
update public.service_requests t set notes = null
from privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
update public.notification_deliveries t set last_error_detail = null
from privacy_subject p where (t.tenant_id, t.recipient_user_id) = (p.tenant_id, p.user_id) and t.last_error_detail is not null;
update public.subscriptions t set referral_code = null, utm_source = null, utm_medium = null, utm_campaign = null, utm_content = null
from privacy_subject p where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id);
update public.crm_activities t set summary = '[erased]', description = null where (t.tenant_id, t.lead_id) in (select tenant_id, id from privacy_crm_lead);
update public.crm_deal_stage_history t set reason = null
where (t.tenant_id, t.deal_id) in (select d.tenant_id, d.id from public.crm_deals d where (d.tenant_id, d.lead_id) in (select tenant_id, id from privacy_crm_lead));
update public.crm_lead_ownership_history t set reason = '[erased]' where (t.tenant_id, t.lead_id) in (select tenant_id, id from privacy_crm_lead);
update public.crm_leads t set full_name = null, company_name = null, phone = null, email = null, notes = null
where (t.tenant_id, t.id) in (select tenant_id, id from privacy_crm_lead);
update public.lead_payment_attempts t set verification_note = null where (t.tenant_id, t.lead_id) in (select tenant_id, id from privacy_lead);
update public.member_leads t set first_name = '[erased]', last_name = '[erased]', phone = '[erased]', notes = null,
  company_name = case when t.lead_kind = 'company' then t.company_name end,
  email = 'erased+' || t.id || '@erased.invalid'
where (t.tenant_id, t.id) in (select tenant_id, id from privacy_lead);
update public.sponsor_roster_entries t set first_name = null, last_name = null, email_normalized = null, optout_token_hash = null,
  email_hmac = case when t.opted_out_at is null then null else t.email_hmac end
from privacy_subject p where t.tenant_id = p.tenant_id and (t.user_id = p.user_id
  or (t.user_id is null and lower(btrim(t.email_normalized)) = p.email));
update public.office_registrations t set member_name = '[erased]', member_email = 'erased+' || t.id || '@erased.invalid'
from privacy_subject p where (t.tenant_id, t.member_user_id) = (p.tenant_id, p.user_id);
update public."user" t set name = '[erased]', email = 'erased+' || t.id || '@erased.invalid', "emailVerified" = false,
  image = null, residence_country = null, referral_code = null, marketing_opt_in = false, "updatedAt" = now()
from privacy_subject p where (t.tenant_id, t.id) = (p.tenant_id, p.user_id);
```

## 6. Erase the approved closed cases

Without approved cases this block changes nothing. When a document name goes, the database itself marks the valuation or consent that rests on this document as revoked and writes an audit entry.

```sql
-- block: erase-cases
update public.claim t set title = '[erased]', description = null, "companyName" = '[erased]'
where (t.tenant_id, t.id) in (select tenant_id, id from privacy_approved_case);
update public.claim_messages t set content = '[erased]' where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case);
update public.claim_threads t set subject = '[erased]', external_reference = null, insurer_claim_no = null, policy_no = null
where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case);
update public.claim_stage_history t set note = null where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case);
update public.claim_case_fields t set insurance_proof_reference = null, outside_handling_party = null
where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case);
update public.claim_information_requests t set requested_information = '[erased]', explanation_for_member = '[erased]'
where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case);
update public.claim_escalation_agreements t set decision_reason = null where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case);
update public.claim_recovery_no_fee_evidence t set reason = null where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case);
update public.claim_documents t set name = '[erased]' where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case);
update public.documents t set file_name = '[erased]', description = null, deleted_at = coalesce(t.deleted_at, now())
where t.entity_type = 'claim' and (t.tenant_id, t.entity_id) in (select tenant_id, id from privacy_approved_case);
delete from public.claim_tracking_tokens t where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case);
update public.share_packs t set revoked_at = coalesce(t.revoked_at, now())
where t.entity_type = 'claim' and (t.tenant_id, t.entity_id) in (select tenant_id, id from privacy_approved_case);
update public.case_scoped_access_grants t set revoked_at = coalesce(t.revoked_at, now())
where (t.tenant_id, t.case_id) in (select tenant_id, id from privacy_approved_case);
```

## 7. Record the act

```sql
-- block: record
insert into public.domain_event_keys (id, tenant_id, subject_type, subject_id, erased_at)
select gen_random_uuid()::text, p.tenant_id, 'user', p.user_id, now() from privacy_subject p
on conflict (tenant_id, subject_type, subject_id) do update set erased_at = coalesce(public.domain_event_keys.erased_at, now());
update public.event_pii_keys t set key_ciphertext = '[destroyed]', destroyed_at = coalesce(t.destroyed_at, now())
from public.event_pii_references r, privacy_subject p
where (r.tenant_id, r.id) = (t.tenant_id, t.reference_id) and r.tenant_id = p.tenant_id
  and r.subject_type = 'user' and r.subject_id = p.user_id;
insert into public.audit_log (id, tenant_id, action, entity_type, entity_id, metadata)
select gen_random_uuid()::text, p.tenant_id, 'privacy.erasure_executed', 'user', p.user_id,
  jsonb_build_object('requestId', current_setting('privacy.request_id'),
    'cases', (select count(*) from privacy_approved_case), 'method', 'written procedure')
from privacy_subject p;
```

## 8. Search the whole database for what is left

The search reads every table, also one that this file does not know: the rows of the person's tenant where a table has one, and every row where it has none, such as the sessions. Compare each line with the list of kept data in the procedure. A line that is not on that list means `rollback;` and a report to the DPO. The second result names the rows of another account that carry the person's e-mail; they explain a line of the same table, and nothing else does.

```sql
-- block: search
create temp table privacy_leftover (table_name text, column_name text, found bigint) on commit drop;
do $$
declare
  target record;
  tenant constant text := current_setting('privacy.tenant_id');
  hits bigint;
  needles text[];
begin
  -- Whole words only: ana@example.mk is not found inside diana@example.mk.
  select array_agg(distinct '(^|[^[:alnum:]])' || regexp_replace(needle, '([][().*+?^${}|\\-])', '\\\1', 'g') || '($|[^[:alnum:]])')
    into needles from (
    select lower(email) as needle from privacy_subject
    union all select lower(name) from privacy_subject
    union all select lower(btrim(phone)) from privacy_lead
    union all select lower(btrim(phone)) from privacy_crm_lead
    union all select lower(btrim(full_name)) from privacy_crm_lead
    union all select lower(btrim(first_name || ' ' || last_name)) from privacy_lead
  ) words where length(needle) > 4;
  for target in
    select c.table_name, c.column_name, exists (select from information_schema.columns k
      where (k.table_schema, k.table_name, k.column_name) = (c.table_schema, c.table_name, 'tenant_id')) as of_tenant
    from information_schema.columns c
    join information_schema.tables t using (table_schema, table_name)
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
      and (c.data_type in ('text', 'character varying', 'json', 'jsonb') or c.data_type = 'ARRAY')
    order by 1, 2
  loop
    execute format('select count(*) from public.%I t where exists
      (select from unnest($1) needle where lower(t.%I::text) ~ needle)%s', target.table_name, target.column_name,
      case when target.of_tenant then ' and t.tenant_id = $2' else '' end)
      into hits using needles, tenant;
    if hits > 0 then
      insert into privacy_leftover values (target.table_name, target.column_name, hits);
    end if;
  end loop;
end;
$$;
-- What the person's own requests left in the audit log. The search for words cannot find it:
-- an IP address and the name of a browser do not name the person.
insert into privacy_leftover
select 'audit_log', 'metadata.' || k.name, count(*)
from public.audit_log h join privacy_subject p on (p.tenant_id, p.user_id) = (h.tenant_id, h.actor_id)
  cross join (values ('reason'), ('ip'), ('ipAddress'), ('userAgent')) k(name)
where h.metadata ->> k.name is not null and (k.name <> 'reason' or h.action = 'privacy.data_deletion_requested')
group by k.name;
-- The path of a first upload ends in the name that the person gave to the file.
insert into privacy_leftover
select 'claim_documents', 'file_path', count(*) from public.claim_documents d
where (d.tenant_id, d.claim_id) in (select tenant_id, id from privacy_approved_case) and split_part(d.file_path, '/', 7) <> '' having count(*) > 0;
insert into privacy_leftover
select 'documents', 'storage_path', count(*) from public.documents d join privacy_subject p on p.tenant_id = d.tenant_id
where d.storage_path in (select path from privacy_file) and split_part(d.storage_path, '/', 7) <> '' having count(*) > 0;
select table_name, column_name, found from privacy_leftover order by 1, 2;
select table_name, row_id from privacy_other_account order by 1, 2;
```

## 9. List the files that go

A file is one object with one path, but several rows can carry that path, also a row of somebody else. The view names the rows that still hold a file. It leaves out a document whose name is `[erased]`, as the person's are by now, also when that row is somebody else's.

The lists of this block are file paths. A path can hold what a person typed as a file name, also a name or a number, so keep the lists in the restricted folder.

```sql
-- block: path-holders
create or replace temp view privacy_path_holder as
select a.evidence_file_path as path, 'authority' as because from public.claim_authorities a
union all
select c.document_file_path, 'correspondence' from public.claim_correspondence_documents c
union all
select d.file_path, 'correspondence' from public.claim_documents d join public.claim_correspondence_received_documents c
  on (c.tenant_id, c.claim_id, c.claim_document_id) = (d.tenant_id, d.claim_id, d.id)
union all
select i.file_path, 'filed document' from public.claim_inbound_upload_decisions i
union all
select d.file_path, 'document of a case' from public.claim_documents d where d.name <> '[erased]'
union all
select d.storage_path, 'document' from public.documents d where d.file_name <> '[erased]' or d.deleted_at is null
union all
select o.file_url, 'policy' from public.policies o;
```

The first list goes, the second stays. The second reader reads both, and both go into the request record.

```sql
-- block: files-to-delete
create temp table privacy_delete_file on commit drop as
select f.path from (select path from privacy_file union select name from privacy_object_without_row) f
where not exists (select from privacy_path_holder h where h.path = f.path);
select split_part(path, '/', 4) as family, path from privacy_delete_file order by path;
```

```sql
-- block: files-that-stay
select f.path, string_agg(distinct h.because, ', ' order by h.because) as because
from privacy_file f join privacy_path_holder h on h.path = f.path
group by f.path
order by f.path;
```

```sql
-- block: save-list
\copy (select path from privacy_delete_file order by path) to 'files.txt' with (format csv, delimiter E'\x01', quote E'\x02')
```

## 10. Check everything once more, and commit

Other people work while the second reader reads. This block selects again what blocks 5 to 7 erase, not the stops of block 4, and stops when it sees such a row still there, or new since. It names the kind of row and the number. Then nothing is stored: start again with block 1. Paste the whole block with its last line, so that nothing comes between the check and the commit.

```sql
-- block: last-check
do $$
declare
  found text;
begin
  select string_agg(format('%s (%s)', c.row_type, c.rows), ', ' order by c.row_type) into found from (
    select 'session' as row_type, count(*) as rows from public.session t, privacy_subject p
    where t."userId" = p.user_id
    union all
    select 'account' as row_type, count(*) as rows from public.account t, privacy_subject p
    where t."userId" = p.user_id
    union all
    select 'verification' as row_type, count(*) as rows from public.verification t, privacy_subject p
    where (lower(t.identifier) in ('sign-in-otp-' || p.email, 'email-verification-otp-' || p.email, 'forget-password-otp-' || p.email)
        or starts_with(t.identifier, 'change-email-otp-' || p.user_id || ':') or starts_with(t.identifier, 'ida-ui03b:' || p.user_id || ':')
        or t.value = p.user_id or strpos(t.value, '"userId":"' || p.user_id || '"') > 0)
    union all
    select 'push_subscriptions' as row_type, count(*) as rows from public.push_subscriptions t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
    union all
    select 'user_notification_preferences' as row_type, count(*) as rows from public.user_notification_preferences t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
    union all
    select 'user_locale_preferences' as row_type, count(*) as rows from public.user_locale_preferences t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
    union all
    select 'notifications' as row_type, count(*) as rows from public.notifications t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
    union all
    select 'notification_preview_restrictions' as row_type, count(*) as rows from public.notification_preview_restrictions t join public.notifications n on (n.tenant_id, n.id) = (t.tenant_id, t.notification_id)
      join privacy_subject p on (p.tenant_id, p.user_id) = (n.tenant_id, n.user_id)
    where true
    union all
    select 'nps_survey_responses' as row_type, count(*) as rows from public.nps_survey_responses t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
    union all
    select 'nps_survey_tokens' as row_type, count(*) as rows from public.nps_survey_tokens t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
    union all
    select 'engagement_email_sends' as row_type, count(*) as rows from public.engagement_email_sends t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
    union all
    select 'email_campaign_logs' as row_type, count(*) as rows from public.email_campaign_logs t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
    union all
    select 'automation_logs' as row_type, count(*) as rows from public.automation_logs t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
    union all
    select 'free_start_drafts' as row_type, count(*) as rows from public.free_start_drafts t, privacy_subject p
    where (t.tenant_id, t.owner_user_id) = (p.tenant_id, p.user_id)
    union all
    select 'member_notes' as row_type, count(*) as rows from public.member_notes t, privacy_subject p
    where (t.tenant_id, t.member_id) = (p.tenant_id, p.user_id)
    union all
    select 'member_activities' as row_type, count(*) as rows from public.member_activities t, privacy_subject p
    where (t.tenant_id, t.member_id) = (p.tenant_id, p.user_id)
    union all
    select 'agent_clients' as row_type, count(*) as rows from public.agent_clients t, privacy_subject p
    where (t.tenant_id, t.member_id) = (p.tenant_id, p.user_id)
    union all
    select 'partner_discount_usage' as row_type, count(*) as rows from public.partner_discount_usage t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
    union all
    select 'membership_cards' as row_type, count(*) as rows from public.membership_cards t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
    union all
    select 'policies' as row_type, count(*) as rows from public.policies t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
    union all
    select 'membership_family_members' as row_type, count(*) as rows from public.membership_family_members t join privacy_subject p on p.tenant_id = t.tenant_id
    where (t.user_id = p.user_id or (t.user_id is null and t.subscription_id in
      (select s.id from public.subscriptions s where (s.tenant_id, s.user_id) = (p.tenant_id, p.user_id))))
    union all
    select 'lead_downloads' as row_type, count(*) as rows from public.lead_downloads t join privacy_subject p on p.tenant_id = t.tenant_id
    where lower(btrim(t.email)) = p.email
    union all
    select 'documents' as row_type, count(*) as rows from public.documents t join privacy_subject p on p.tenant_id = t.tenant_id
    where ((t.entity_type = 'member' and t.entity_id = p.user_id)
        or (t.entity_type = 'claim' and (t.tenant_id, t.entity_id) in (select tenant_id, id from privacy_approved_case))
        or (t.entity_type = 'policy' and (t.tenant_id, t.entity_id) in (select tenant_id, id from privacy_policy)))
      and (t.file_name <> '[erased]' or t.description is not null or t.deleted_at is null
        or t.storage_path not in (select path from privacy_file))
    union all
    select 'documents of a payment' as row_type, count(*) as rows from public.documents t
    where t.entity_type = 'payment_attempt' and (t.tenant_id, t.entity_id) in
      (select a.tenant_id, a.id from public.lead_payment_attempts a where (a.tenant_id, a.lead_id) in (select tenant_id, id from privacy_lead))
      and (t.file_name <> '[erased]' or t.description is not null)
    union all
    select 'document_access_log' as row_type, count(*) as rows from public.document_access_log t, privacy_subject p
    where (t.tenant_id, t.accessed_by) = (p.tenant_id, p.user_id)
      and (t.ip_address is not null or t.user_agent is not null)
    union all
    select 'support_handoffs' as row_type, count(*) as rows from public.support_handoffs t, privacy_subject p
    where (t.tenant_id, t.member_id) = (p.tenant_id, p.user_id)
      and (t.subject <> '[erased]' or t.message <> '[erased]' or t.public_response <> '[erased]' or t.member_reply <> '[erased]'
        or t.close_reason is not null or t.reassign_reason is not null)
    union all
    select 'service_requests' as row_type, count(*) as rows from public.service_requests t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
      and (t.notes is not null)
    union all
    select 'notification_deliveries' as row_type, count(*) as rows from public.notification_deliveries t, privacy_subject p
    where (t.tenant_id, t.recipient_user_id) = (p.tenant_id, p.user_id)
      and (t.last_error_detail is not null)
    union all
    select 'subscriptions' as row_type, count(*) as rows from public.subscriptions t, privacy_subject p
    where (t.tenant_id, t.user_id) = (p.tenant_id, p.user_id)
      and (t.referral_code is not null or t.utm_source is not null or t.utm_medium is not null
        or t.utm_campaign is not null or t.utm_content is not null)
    union all
    select 'crm_activities' as row_type, count(*) as rows from public.crm_activities t
    where (t.tenant_id, t.lead_id) in (select tenant_id, id from privacy_crm_lead)
      and (t.summary <> '[erased]' or t.description is not null)
    union all
    select 'crm_deal_stage_history' as row_type, count(*) as rows from public.crm_deal_stage_history t
    where (t.tenant_id, t.deal_id) in (select d.tenant_id, d.id from public.crm_deals d
      where (d.tenant_id, d.lead_id) in (select tenant_id, id from privacy_crm_lead))
      and (t.reason is not null)
    union all
    select 'crm_lead_ownership_history' as row_type, count(*) as rows from public.crm_lead_ownership_history t
    where (t.tenant_id, t.lead_id) in (select tenant_id, id from privacy_crm_lead)
      and (t.reason <> '[erased]')
    union all
    select 'crm_leads' as row_type, count(*) as rows from public.crm_leads t join privacy_subject p on p.tenant_id = t.tenant_id
    where ((t.tenant_id, t.id) in (select tenant_id, id from privacy_crm_lead) or lower(btrim(t.email)) = p.email)
      and (t.full_name is not null or t.company_name is not null or t.phone is not null or t.email is not null or t.notes is not null)
    union all
    select 'lead_payment_attempts' as row_type, count(*) as rows from public.lead_payment_attempts t
    where (t.tenant_id, t.lead_id) in (select tenant_id, id from privacy_lead)
      and (t.verification_note is not null)
    union all
    select 'member_leads' as row_type, count(*) as rows from public.member_leads t join privacy_subject p on p.tenant_id = t.tenant_id
    where ((t.tenant_id, t.id) in (select tenant_id, id from privacy_lead) or t.converted_user_id = p.user_id
        or (t.converted_user_id is null and lower(btrim(t.email)) = p.email))
      and (t.first_name <> '[erased]' or t.last_name <> '[erased]' or t.phone <> '[erased]' or t.notes is not null
        or (t.lead_kind <> 'company' and t.company_name is not null) or t.email <> 'erased+' || t.id || '@erased.invalid')
    union all
    select 'sponsor_roster_entries' as row_type, count(*) as rows from public.sponsor_roster_entries t join privacy_subject p on p.tenant_id = t.tenant_id
    where (t.user_id = p.user_id
        or (t.user_id is null and lower(btrim(t.email_normalized)) = p.email))
      and (t.first_name is not null or t.last_name is not null or t.email_normalized is not null or t.optout_token_hash is not null
        or (t.opted_out_at is null and t.email_hmac is not null))
    union all
    select 'office_registrations' as row_type, count(*) as rows from public.office_registrations t, privacy_subject p
    where (t.tenant_id, t.member_user_id) = (p.tenant_id, p.user_id)
      and (t.member_name <> '[erased]' or t.member_email <> 'erased+' || t.id || '@erased.invalid')
    union all
    select 'user' as row_type, count(*) as rows from public."user" t, privacy_subject p
    where (t.tenant_id, t.id) = (p.tenant_id, p.user_id)
      and (t.name <> '[erased]' or t.email <> 'erased+' || t.id || '@erased.invalid' or t."emailVerified" or t.image is not null
        or t.residence_country is not null or t.referral_code is not null or t.marketing_opt_in is not false
        or t."updatedAt" <> now()::timestamp)
    union all
    select 'claim that is new' as row_type, count(*) as rows from public.claim t, privacy_subject p
    where (t.tenant_id, t."userId") = (p.tenant_id, p.user_id)
      and (t.tenant_id, t.id) not in (select tenant_id, id from privacy_case)
    union all
    select 'claim' as row_type, count(*) as rows from public.claim t
    where (t.tenant_id, t.id) in (select tenant_id, id from privacy_approved_case)
      and (t.title <> '[erased]' or t.description is not null or t."companyName" <> '[erased]')
    union all
    select 'claim_messages' as row_type, count(*) as rows from public.claim_messages t
    where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case)
      and (t.content <> '[erased]')
    union all
    select 'claim_threads' as row_type, count(*) as rows from public.claim_threads t
    where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case)
      and (t.subject <> '[erased]' or t.external_reference is not null or t.insurer_claim_no is not null or t.policy_no is not null)
    union all
    select 'claim_stage_history' as row_type, count(*) as rows from public.claim_stage_history t
    where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case)
      and (t.note is not null)
    union all
    select 'claim_case_fields' as row_type, count(*) as rows from public.claim_case_fields t
    where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case)
      and (t.insurance_proof_reference is not null or t.outside_handling_party is not null)
    union all
    select 'claim_information_requests' as row_type, count(*) as rows from public.claim_information_requests t
    where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case)
      and (t.requested_information <> '[erased]' or t.explanation_for_member <> '[erased]')
    union all
    select 'claim_escalation_agreements' as row_type, count(*) as rows from public.claim_escalation_agreements t
    where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case)
      and (t.decision_reason is not null)
    union all
    select 'claim_recovery_no_fee_evidence' as row_type, count(*) as rows from public.claim_recovery_no_fee_evidence t
    where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case)
      and (t.reason is not null)
    union all
    select 'claim_documents' as row_type, count(*) as rows from public.claim_documents t
    where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case)
      and (t.name <> '[erased]' or t.file_path not in (select path from privacy_file))
    union all
    select 'claim_tracking_tokens' as row_type, count(*) as rows from public.claim_tracking_tokens t
    where (t.tenant_id, t.claim_id) in (select tenant_id, id from privacy_approved_case)
    union all
    select 'share_packs' as row_type, count(*) as rows from public.share_packs t
    where t.entity_type = 'claim' and (t.tenant_id, t.entity_id) in (select tenant_id, id from privacy_approved_case)
      and (t.revoked_at is null)
    union all
    select 'case_scoped_access_grants' as row_type, count(*) as rows from public.case_scoped_access_grants t
    where (t.tenant_id, t.case_id) in (select tenant_id, id from privacy_approved_case)
      and (t.revoked_at is null)
    union all
    select 'event_pii_keys' as row_type, count(*) as rows from public.event_pii_keys t join public.event_pii_references r on (r.tenant_id, r.id) = (t.tenant_id, t.reference_id)
      join privacy_subject p on p.tenant_id = r.tenant_id
    where r.subject_type = 'user' and r.subject_id = p.user_id
      and (t.key_ciphertext <> '[destroyed]' or t.destroyed_at is null)
    union all
    select 'file without a row', count(*) from privacy_object_without_row o
    where o.name not in (select path from privacy_delete_file)
  ) c where c.rows > 0;
  if found is not null then
    raise exception 'STOP: rows of the person are still there or new: %. Start again with block 1', found;
  end if;
end;
$$;
commit;
```

A row that somebody stores between this check and the `commit` is not seen. With read committed transactions that is the time of one command, normally less than a second. Step C11 of the procedure looks for it afterwards.

## 11. After the commit: delete the files

Somebody can store a new row for a listed path after the commit. So run block `path-holders` and this block again directly before each deletion, also in a new session. It reads the saved list and answers for each file that is still in the bucket. Delete only a file with the answer `delete`, one at a time. A file with the answer `stays` is not deleted; report it to the DPO.

```sql
-- block: file-check
begin;
create temp table privacy_listed_file (path text) on commit drop;
\copy privacy_listed_file from 'files.txt' with (format csv, delimiter E'\x01', quote E'\x02')
select o.bucket_id, l.path, case when exists (select from privacy_path_holder h where h.path = l.path) then 'stays: '
  || (select string_agg(distinct h.because, ', ') from privacy_path_holder h where h.path = l.path) else 'delete' end as answer
from privacy_listed_file l join storage.objects o on o.name = l.path and o.bucket_id in ('claim-evidence', 'policies')
order by l.path;
rollback;
```

The time between this answer and the click in the storage console stays open: the database cannot lock a file of the storage. Keep it under one minute; after that run the block again.
