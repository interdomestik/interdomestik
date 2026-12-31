import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Block 3 of privacy-rights-statements.md, narrowed by rights-approved.md (S, C, H, F
// and Copy payload). Case references use the public number. Edit stamps stay private.
const expected =
  `account name email emailVerified residenceCountry memberNumber marketingOptIn consentAt referralCode createdAt
sign_in_methods provider createdAt
sessions ipAddress userAgent createdAt expiresAt
legal_acceptances document version language acceptedAt
subscriptions cancel_at_period_end canceled_at created_at current_period_end current_period_start plan_key status
membership_periods ends_before starts_on
membership_cards card_number expires_at issued_at revoked_at status
membership_sales amount_mkd_minor channel due_on kind plan_members_included plan_tier price_currency price_minor sold_at sold_on voided_at
membership_payments amount_mkd_minor channel document_number document_series document_type fiscal_number fiscal_series issued_at
invoices amount_total created_at currency_code provider status
renewal_notices periodEnd state endedAt
imported_membership origin evidence paidThrough verifiedAt
office_registration name email state
company_list firstName lastName email addedAt optedOutAt leftCompanyAt
first_contact company_name lead_kind status created_at email first_name last_name phone
sales_contact company_name stage type created_at email full_name phone
downloads marketing_opt_in resource_code downloaded_at email
family_members ownEntry name relationship
notification_settings email_claim_updates email_marketing email_newsletter in_app_all push_claim_updates push_messages
language locale
push_devices userAgent createdAt
notifications content created_at is_read title type
survey_answers score comment createdAt
service_emails kind status sentAt
campaign_emails campaign sentAt
deliveries kind channel state sentAt
saved_drafts category counterparty created_at desired_outcome incident_date issue_type summary
cases amount category claim_number companyName createdAt currency description incident_country_code title case_lifecycle_state recovery_lifecycle_state
case_facts case case_follow_up_at coverage_verification_status insurance_proof_reference other_vehicle_country_code outside_handling_party
case_messages case content createdAt from
case_history case from to at
case_documents case type size
case_requests case requested explanation dueAt
case_authorities case kind scope purpose grantedAt expiresAt revokedAt
case_correspondence case direction organisation channel at body
case_agreements case accepted_at created_at decision_type decline_reason_code signed_at terms_version
document_reading_consents consent_type granted_at locale privacy_version processing_purpose recorded_at status withdrawn_at
policies created_at
help_requests subject message status answer reply createdAt
contact_requests outcome createdAt
service_requests service status requestedAt
services_used service usedAt
partner_discounts partner usedAt
referrals role status createdAt
referral_rewards status cents currency
document_views access at ipAddress
own_actions action at reason ipAddress userAgent
notes_for_review type content createdAt
activities_for_review type subject description
documents type size
first_payments method status amount currency
help_reasons_for_review closed reassigned
contact_notes_for_review`.split('\n');

function objectKeys(call: string) {
  const start = 'jsonb_build_object(';
  assert.ok(call.startsWith(start) && call.endsWith(')'), call);
  const tokens = call
    .slice(start.length, -1)
    .matchAll(/'(?:''|[^'])*'|"(?:""|[^"])*"|[(),]|[^'"(),]+/gu);
  const argumentsInOrder = [''];
  let depth = 0;
  for (const [token] of tokens) {
    if (token === ',' && depth === 0) {
      argumentsInOrder.push('');
      continue;
    }
    depth += Number(token === '(') - Number(token === ')');
    argumentsInOrder[argumentsInOrder.length - 1] += token;
  }
  assert.equal(depth, 0, call);
  assert.equal(argumentsInOrder.length % 2, 0, call);
  return argumentsInOrder
    .filter((_, index) => index % 2 === 0)
    .map(key => {
      assert.match(key.trim(), /^'[a-zA-Z_]+'$/u);
      return key.trim().slice(1, -1);
    });
}

function copyBranches(projection: string) {
  const headers = [...projection.matchAll(/^ {8}SELECT (\d+), '(\w+)', ARRAY\[[^\n]*?\], /gmu)];
  return headers.map(([header, number, part], index) => {
    const valueAndSource = projection.slice(
      headers[index].index + header.length,
      headers[index + 1]?.index
    );
    const source =
      /(^ {9,10}FROM )| FROM (?:first_contact_data|sales_contact_data|attempt_data) d/mu.exec(
        valueAndSource
      );
    assert.ok(
      source && source.index > 0,
      `Missing value or FROM for copy part ${number} (${part})`
    );
    const value = valueAndSource.slice(0, source.index);
    return [number, part, source[1] ? value.trimEnd() : value] as const;
  });
}

function compareKeys(a: string, b: string) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function proveCopyShape() {
  const migration = readFileSync(
    new URL('../drizzle/0134_wp13c_privacy_copy.sql', import.meta.url),
    'utf8'
  );
  const projection = migration.split(') AS parts(number, name, item_key, value)')[0];
  const branches = copyBranches(projection);
  const objects = branches.filter(([n]) => Number(n) < 53);
  const scalar = branches.filter(([n]) => Number(n) === 53);
  assert.equal(expected.length, 53);
  assert.deepEqual(
    objects.map(([n]) => Number(n)),
    Array.from({ length: 52 }, (_, index) => index + 1)
  );
  const differences = objects.flatMap(([n, part, value]) => {
    const [name, ...keys] = expected[Number(n) - 1].split(' ');
    const actual = [...objectKeys(value)].sort(compareKeys).join(' ');
    const wanted = [...keys].sort(compareKeys).join(' ');
    return part === name && actual === wanted ? [] : [{ n, part, actual, name, wanted }];
  });
  assert.deepEqual(differences, []);
  assert.deepEqual(
    scalar.map(([, part, value]) => [part, value]),
    ['d.notes', 'd.notes', 'd.verification_note'].map(value => [expected[52], `to_jsonb(${value})`])
  );
}
