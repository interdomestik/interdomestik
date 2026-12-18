// @vitest-environment node

import { sql } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';

import {
  runtimeRole,
  withPaymentPortDatabase,
  type PaymentPortDatabase,
} from '../../../../../packages/database/test/exchange-rates.fixture';
import {
  accepted,
  saleFixture,
} from '../../../../../packages/domain-membership-billing/src/test/__tests__/individual-sales/individual-sales.test-support';

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), headers: vi.fn() }));

vi.mock('next/headers', () => ({ headers: mocks.headers }));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));

async function effects(admin: PaymentPortDatabase['admin'], tenantId: string) {
  const [counts] = await admin`select
    (select count(*)::int from public.membership_sale_claims where tenant_id = ${tenantId}) as claims,
    (select count(*)::int from public.membership_sales where tenant_id = ${tenantId}) as sales,
    (select count(*)::int from public.membership_ledger_entries where tenant_id = ${tenantId}) as charges,
    (select count(*)::int from public.membership_payments where tenant_id = ${tenantId}) as payments,
    (select count(*)::int from public.audit_log
      where tenant_id = ${tenantId} and entity_type = 'membership_payment') as audits,
    (select count(*)::int from public.membership_cash_hand_ins where tenant_id = ${tenantId}) as hand_ins,
    (select count(*)::int from public.membership_payment_settlements where tenant_id = ${tenantId}) as settlements,
    (select count(*)::int from public.membership_payment_reconciliations
      where tenant_id = ${tenantId}) as reconciliations,
    (select count(*)::int from public.membership_periods where tenant_id = ${tenantId}) as periods,
    (select count(*)::int from public.subscriptions where tenant_id = ${tenantId}) as subscriptions,
    (select count(*)::int from public.membership_cards where tenant_id = ${tenantId}) as cards`;
  return counts;
}

it(
  'collects and replays one staff cash receipt through the Web action under restricted PostgreSQL',
  { skip: process.env.REQUIRE_RLS_INTEGRATION !== '1', timeout: 60_000 },
  async () => {
    const adminUrl = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;
    if (!adminUrl)
      throw new Error('E2E_DATABASE_URL or DATABASE_URL is required for the PG17.12 web RLS proof');
    vi.stubEnv('DATABASE_URL', adminUrl);
    try {
      await withPaymentPortDatabase(
        async db => {
          const { admin } = db;
          const [{ database }] = await admin<{ database: string }[]>`
            select current_database() as database
          `;
          expect(database).toMatch(/^wp07_payment_[a-f0-9]{12}$/u);

          // The journal's stock runtime grants apply to the action and the fixture's Billing calls.
          const { tenantId, homeBranch, staff, member, legalEntityId, sellable } =
            await saleFixture(db);
          const offer = await sellable();
          const input = {
            sale: { ...accepted(offer, { memberUserId: member.id }), channel: 'cash' },
            fiscalSeries: 'SK-01',
            fiscalNumber: '0123',
          };

          const headers = new Headers();
          mocks.headers.mockResolvedValue(headers);
          mocks.getSession.mockResolvedValue({
            user: {
              id: staff.id,
              name: 'Synthetic user',
              email: `${staff.id}@example.test`,
              tenantId,
              accessTenantId: tenantId,
              role: staff.role,
              branchId: homeBranch,
              agentId: null,
            },
            session: {},
          });
          const { authorizeSessionTenant } = await import('@/lib/tenant-authority.server');
          const { withPrincipalTenantContext } =
            await import('@interdomestik/database/free-start-drafts');
          const auth = await authorizeSessionTenant(headers);
          if (!auth) throw new Error('The synthetic staff session must authenticate');
          const wireScope = () =>
            withPrincipalTenantContext(auth.authority, async tx => {
              const [row] = await tx.execute(sql`
                select current_database() as database, pg_backend_pid() as pid,
                  current_setting('server_version_num')::int as version,
                  session_user as login, current_user as role, rolsuper, rolbypassrls,
                  row_security_active('public.membership_payments') as payment_rls,
                  current_setting('app.current_tenant_id') as tenant,
                  current_setting('app.current_access_tenant_id') as access_tenant,
                  current_setting('app.current_actor_id') as actor,
                  current_setting('app.current_actor_role') as actor_role,
                  current_setting('app.current_actor_branch_id') as office
                from pg_roles where rolname = current_user
              `);
              return row;
            });
          const wire = await wireScope();
          expect(wire).toEqual({
            database,
            pid: expect.any(Number),
            version: 170012,
            login: runtimeRole,
            role: runtimeRole,
            rolsuper: false,
            rolbypassrls: false,
            payment_rls: true,
            tenant: tenantId,
            access_tenant: tenantId,
            actor: staff.id,
            actor_role: 'staff',
            office: homeBranch,
          });
          mocks.getSession.mockClear();

          const empty = {
            claims: 0,
            sales: 0,
            charges: 0,
            payments: 0,
            audits: 0,
            hand_ins: 0,
            settlements: 0,
            reconciliations: 0,
            periods: 0,
            subscriptions: 0,
            cards: 0,
          };
          expect(await effects(admin, tenantId)).toEqual(empty);

          const { collectOfficeCash } = await import('./office-cash');
          const first = await collectOfficeCash(input);
          expect(first).toMatchObject({
            success: true,
            data: {
              id: expect.any(String),
              saleId: expect.any(String),
              issuedAt: expect.any(Date),
            },
          });
          if (!first.success || !first.data) throw new Error('Expected the stored cash receipt');
          const { id, saleId, issuedAt } = first.data;
          expect(first.data).toStrictEqual({
            id,
            saleId,
            documentSeries: 'OFFICE',
            documentNumber: saleId,
            issuedAt,
          });

          const readFacts = () => admin`
            select p.id, p.sale_id, p.legal_entity_id, p.channel, p.amount_mkd_minor::text as amount,
              p.issuer_id, p.office_id, p.document_type, p.document_version,
              p.document_series, p.document_number, p.fiscal_series, p.fiscal_number, p.issued_at,
              floor(extract(epoch from p.issued_at) * 1000)::text as issued_at_ms,
              s.operation_key, s.member_user_id, s.sold_by, s.branch_id
            from public.membership_payments p
            join public.membership_sales s on (s.tenant_id, s.id) = (p.tenant_id, p.sale_id)
            where p.tenant_id = ${tenantId}
          `;
          const facts = await readFacts();
          expect(
            [...facts].map(({ issued_at: _rawIssuedAt, issued_at_ms, ...fact }) => ({
              ...fact,
              issued_at: issued_at_ms,
            }))
          ).toEqual([
            {
              id,
              sale_id: saleId,
              legal_entity_id: legalEntityId,
              channel: 'cash',
              amount: offer.amountMkdMinor.toString(),
              issuer_id: staff.id,
              office_id: homeBranch,
              document_type: 'internal_receipt',
              document_version: 1,
              document_series: 'OFFICE',
              document_number: saleId,
              fiscal_series: input.fiscalSeries,
              fiscal_number: input.fiscalNumber,
              issued_at: issuedAt.getTime().toString(),
              operation_key: input.sale.operationKey,
              member_user_id: member.id,
              sold_by: staff.id,
              branch_id: homeBranch,
            },
          ]);
          const audits = await admin`
            select action, actor_id, entity_id from public.audit_log
            where tenant_id = ${tenantId} and entity_type = 'membership_payment'
          `;
          expect([...audits]).toEqual([
            { action: 'membership.cash_collected', actor_id: staff.id, entity_id: id },
          ]);
          const collected = { ...empty, claims: 1, sales: 1, charges: 1, payments: 1, audits: 1 };
          expect(await effects(admin, tenantId)).toEqual(collected);

          const replay = await collectOfficeCash(structuredClone(input));
          expect(JSON.stringify(replay)).toBe(JSON.stringify(first));
          expect([...(await readFacts())]).toEqual([...facts]);
          expect(await effects(admin, tenantId)).toEqual(collected);
          expect(await wireScope()).toEqual(wire);
          expect(mocks.getSession.mock.calls).toEqual([[{ headers }], [{ headers }]]);
        },
        undefined,
        1
      );
    } finally {
      vi.unstubAllEnvs();
    }
  }
);
