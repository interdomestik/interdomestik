-- WP-08 payment, document, custody, closing and reconciliation facts.
-- Scope append-only access to the current office principal before granting runtime access.
-- Only the admitted business columns are insertable. The database supplies event timestamps.
-- UPDATE(id) on sales permits a shared row lock; the existing sales trigger refuses all identity updates.
-- Bank settlement requires a distinct recorder's immutable statement evidence.
-- The office close is written only through the scoped deposit and close capability.
-- The independent unique index retains the existing sale contract and supports the full payment FK.
CREATE UNIQUE INDEX "membership_sales_payment_scope_uq" ON "membership_sales" USING btree ("tenant_id","legal_entity_id","id","channel","amount_mkd_minor");
--> statement-breakpoint
CREATE TABLE "membership_office_cash_close_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"office_id" text NOT NULL,
	"business_date" date NOT NULL,
	"payment_id" uuid NOT NULL,
	"collector_id" text NOT NULL,
	"state" text NOT NULL,
	CONSTRAINT "membership_office_cash_close_items_scope_uq" UNIQUE("tenant_id","legal_entity_id","office_id","business_date","payment_id"),
	CONSTRAINT "membership_office_cash_close_items_state_ck" CHECK ("membership_office_cash_close_items"."state" in ('collected', 'handed_in', 'verified'))
);
--> statement-breakpoint
ALTER TABLE "membership_office_cash_close_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "membership_office_cash_closes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"office_id" text NOT NULL,
	"business_date" date NOT NULL,
	"closed_by" text NOT NULL,
	"closed_at" timestamp with time zone NOT NULL,
	"opening_amount_mkd_minor" bigint NOT NULL,
	"collected_amount_mkd_minor" bigint NOT NULL,
	"deposited_amount_mkd_minor" bigint NOT NULL,
	"ending_amount_mkd_minor" bigint NOT NULL,
	CONSTRAINT "membership_office_cash_closes_scope_uq" UNIQUE("tenant_id","legal_entity_id","office_id","business_date"),
	CONSTRAINT "membership_office_cash_closes_office_day_uq" UNIQUE("tenant_id","office_id","business_date"),
	CONSTRAINT "membership_office_cash_closes_facts_ck" CHECK (
      isfinite("membership_office_cash_closes"."closed_at") and isfinite("membership_office_cash_closes"."business_date")
      and "membership_office_cash_closes"."opening_amount_mkd_minor" >= 0 and "membership_office_cash_closes"."collected_amount_mkd_minor" >= 0
      and "membership_office_cash_closes"."deposited_amount_mkd_minor" >= 0 and "membership_office_cash_closes"."ending_amount_mkd_minor" >= 0
      and "membership_office_cash_closes"."ending_amount_mkd_minor"::numeric = "membership_office_cash_closes"."opening_amount_mkd_minor"::numeric + "membership_office_cash_closes"."collected_amount_mkd_minor" - "membership_office_cash_closes"."deposited_amount_mkd_minor"
    )
);
--> statement-breakpoint
ALTER TABLE "membership_office_cash_closes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "membership_payment_reconciliations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"payment_id" uuid NOT NULL,
	"recorded_by" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
	"evidence_ref" text NOT NULL,
	CONSTRAINT "membership_payment_reconciliations_scope_uq" UNIQUE("tenant_id","legal_entity_id","payment_id"),
	CONSTRAINT "membership_payment_reconciliations_facts_ck" CHECK (
      isfinite("membership_payment_reconciliations"."recorded_at") and "membership_payment_reconciliations"."evidence_ref" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
    )
);
--> statement-breakpoint
ALTER TABLE "membership_payment_reconciliations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "membership_cash_hand_ins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"payment_id" uuid NOT NULL,
	"office_id" text NOT NULL,
	"collector_id" text NOT NULL,
	"receiver_id" text NOT NULL,
	"handed_in_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
	CONSTRAINT "membership_cash_hand_ins_scope_uq" UNIQUE("tenant_id","legal_entity_id","payment_id"),
	CONSTRAINT "membership_cash_hand_ins_facts_ck" CHECK (isfinite("membership_cash_hand_ins"."handed_in_at") and "membership_cash_hand_ins"."collector_id" <> "membership_cash_hand_ins"."receiver_id")
);
--> statement-breakpoint
ALTER TABLE "membership_cash_hand_ins" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "membership_payment_settlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"payment_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"amount_mkd_minor" bigint NOT NULL,
	"issuer_id" text NOT NULL,
	"verifier_id" text NOT NULL,
	"verified_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
	"cash_hand_in_payment_id" uuid,
	"statement_account_ref" text,
	"statement_item_ref" text,
	"transfer_reference" text,
	CONSTRAINT "membership_payment_settlements_scope_uq" UNIQUE("tenant_id","legal_entity_id","payment_id"),
	CONSTRAINT "membership_payment_settlements_statement_uq" UNIQUE("tenant_id","legal_entity_id","statement_account_ref","statement_item_ref"),
	CONSTRAINT "membership_payment_settlements_actor_ck" CHECK (isfinite("membership_payment_settlements"."verified_at") and "membership_payment_settlements"."issuer_id" <> "membership_payment_settlements"."verifier_id"),
	CONSTRAINT "membership_payment_settlements_channel_ck" CHECK (
      ("membership_payment_settlements"."channel" = 'cash' and "membership_payment_settlements"."cash_hand_in_payment_id" is not null
        and "membership_payment_settlements"."cash_hand_in_payment_id" = "membership_payment_settlements"."payment_id"
        and "membership_payment_settlements"."statement_account_ref" is null and "membership_payment_settlements"."statement_item_ref" is null
        and "membership_payment_settlements"."transfer_reference" is null)
      or
      ("membership_payment_settlements"."channel" = 'bank_transfer' and "membership_payment_settlements"."cash_hand_in_payment_id" is null
        and "membership_payment_settlements"."statement_account_ref" is not null and "membership_payment_settlements"."statement_account_ref" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
        and "membership_payment_settlements"."statement_item_ref" is not null and "membership_payment_settlements"."statement_item_ref" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
        and "membership_payment_settlements"."transfer_reference" is not null)
    )
);
--> statement-breakpoint
ALTER TABLE "membership_payment_settlements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "membership_payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"sale_id" text NOT NULL,
	"channel" text NOT NULL,
	"amount_mkd_minor" bigint NOT NULL,
	"issuer_id" text NOT NULL,
	"issued_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
	"document_type" text NOT NULL,
	"document_version" integer NOT NULL,
	"document_series" text NOT NULL,
	"document_number" text NOT NULL,
	"office_id" text,
	"fiscal_series" text,
	"fiscal_number" text,
	"transfer_reference" text,
	CONSTRAINT "membership_payments_sale_uq" UNIQUE("tenant_id","sale_id"),
	CONSTRAINT "membership_payments_fact_scope_uq" UNIQUE("tenant_id","legal_entity_id","id","channel","amount_mkd_minor","issuer_id"),
	CONSTRAINT "membership_payments_cash_scope_uq" UNIQUE("tenant_id","legal_entity_id","id","office_id","issuer_id"),
	CONSTRAINT "membership_payments_invoice_scope_uq" UNIQUE("tenant_id","legal_entity_id","id","transfer_reference"),
	CONSTRAINT "membership_payments_number_uq" UNIQUE("tenant_id","legal_entity_id","document_series","document_number"),
	CONSTRAINT "membership_payments_fiscal_uq" UNIQUE("tenant_id","legal_entity_id","office_id","fiscal_series","fiscal_number"),
	CONSTRAINT "membership_payments_transfer_reference_uq" UNIQUE("tenant_id","legal_entity_id","transfer_reference"),
	CONSTRAINT "membership_payments_document_ck" CHECK (
      isfinite("membership_payments"."issued_at") and "membership_payments"."document_version" > 0
      and "membership_payments"."document_type" ~ '^[a-z][a-z0-9_]{0,63}$'
      and "membership_payments"."document_series" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
      and "membership_payments"."document_number" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
    ),
	CONSTRAINT "membership_payments_channel_ck" CHECK (
      ("membership_payments"."channel" = 'cash' and "membership_payments"."office_id" is not null
        and "membership_payments"."fiscal_series" is not null and "membership_payments"."fiscal_series" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
        and "membership_payments"."fiscal_number" is not null and "membership_payments"."fiscal_number" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
        and "membership_payments"."transfer_reference" is null)
      or
      ("membership_payments"."channel" = 'bank_transfer' and "membership_payments"."office_id" is null
        and "membership_payments"."fiscal_series" is null and "membership_payments"."fiscal_number" is null
        and "membership_payments"."transfer_reference" is not null and "membership_payments"."transfer_reference" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$')
    )
);
--> statement-breakpoint
ALTER TABLE "membership_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "membership_office_cash_close_items" ADD CONSTRAINT "membership_office_cash_close_items_close_fk" FOREIGN KEY ("tenant_id","legal_entity_id","office_id","business_date") REFERENCES "public"."membership_office_cash_closes"("tenant_id","legal_entity_id","office_id","business_date") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_office_cash_closes" ADD CONSTRAINT "membership_office_cash_closes_entity_fk" FOREIGN KEY ("tenant_id","legal_entity_id") REFERENCES "public"."legal_entities"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_office_cash_closes" ADD CONSTRAINT "membership_office_cash_closes_office_fk" FOREIGN KEY ("tenant_id","office_id") REFERENCES "public"."branches"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_office_cash_closes" ADD CONSTRAINT "membership_office_cash_closes_actor_fk" FOREIGN KEY ("tenant_id","closed_by") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_payment_reconciliations" ADD CONSTRAINT "membership_payment_reconciliations_actor_fk" FOREIGN KEY ("tenant_id","recorded_by") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_cash_hand_ins" ADD CONSTRAINT "membership_cash_hand_ins_receiver_fk" FOREIGN KEY ("tenant_id","receiver_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_payment_settlements" ADD CONSTRAINT "membership_payment_settlements_cash_fk" FOREIGN KEY ("tenant_id","legal_entity_id","cash_hand_in_payment_id") REFERENCES "public"."membership_cash_hand_ins"("tenant_id","legal_entity_id","payment_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_payment_settlements" ADD CONSTRAINT "membership_payment_settlements_verifier_fk" FOREIGN KEY ("tenant_id","verifier_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_payments" ADD CONSTRAINT "membership_payments_sale_fk" FOREIGN KEY ("tenant_id","legal_entity_id","sale_id","channel","amount_mkd_minor") REFERENCES "public"."membership_sales"("tenant_id","legal_entity_id","id","channel","amount_mkd_minor") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_payments" ADD CONSTRAINT "membership_payments_issuer_fk" FOREIGN KEY ("tenant_id","issuer_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_payments" ADD CONSTRAINT "membership_payments_office_fk" FOREIGN KEY ("tenant_id","office_id") REFERENCES "public"."branches"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "membership_office_cash_close_items" ADD CONSTRAINT "membership_office_cash_close_items_payment_fk" FOREIGN KEY ("tenant_id","legal_entity_id","payment_id","office_id","collector_id") REFERENCES "public"."membership_payments"("tenant_id","legal_entity_id","id","office_id","issuer_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_payment_reconciliations" ADD CONSTRAINT "membership_payment_reconciliations_settlement_fk" FOREIGN KEY ("tenant_id","legal_entity_id","payment_id") REFERENCES "public"."membership_payment_settlements"("tenant_id","legal_entity_id","payment_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_cash_hand_ins" ADD CONSTRAINT "membership_cash_hand_ins_payment_fk" FOREIGN KEY ("tenant_id","legal_entity_id","payment_id","office_id","collector_id") REFERENCES "public"."membership_payments"("tenant_id","legal_entity_id","id","office_id","issuer_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_payment_settlements" ADD CONSTRAINT "membership_payment_settlements_payment_fk" FOREIGN KEY ("tenant_id","legal_entity_id","payment_id","channel","amount_mkd_minor","issuer_id") REFERENCES "public"."membership_payments"("tenant_id","legal_entity_id","id","channel","amount_mkd_minor","issuer_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_payment_settlements" ADD CONSTRAINT "membership_payment_settlements_invoice_fk" FOREIGN KEY ("tenant_id","legal_entity_id","payment_id","transfer_reference") REFERENCES "public"."membership_payments"("tenant_id","legal_entity_id","id","transfer_reference") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
--> statement-breakpoint
CREATE POLICY "membership_payments_select" ON "membership_payments" AS PERMISSIVE FOR SELECT TO public USING ("membership_payments"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payments"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payments"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payments"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    )
    and (("membership_payments"."channel" = 'bank_transfer' and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin')) or ("membership_payments"."channel" = 'cash' and exists (
      select 1 from public.branches office
      where office.tenant_id = "membership_payments"."tenant_id"
        and office.id = "membership_payments"."office_id" and office.is_active
    ) and ((nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'staff' and "membership_payments"."issuer_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
      and "membership_payments"."office_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')) or (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin')
      and ("membership_payments"."office_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '') or (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'admin' and nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '') is null)))))));
--> statement-breakpoint
CREATE POLICY "membership_payments_insert" ON "membership_payments" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("membership_payments"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payments"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payments"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payments"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
      for share of actor
    )
    and "membership_payments"."issuer_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
    and (("membership_payments"."channel" = 'cash' and (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'staff' and "membership_payments"."issuer_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
      and "membership_payments"."office_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')) and exists (
      select 1 from public.branches office
      where office.tenant_id = "membership_payments"."tenant_id"
        and office.id = "membership_payments"."office_id" and office.is_active
      for share of office
    )) or ("membership_payments"."channel" = 'bank_transfer' and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin')))
    and exists (
      select 1 from public.membership_sales parent
      where parent.tenant_id = "membership_payments"."tenant_id"
        and parent.legal_entity_id = "membership_payments"."legal_entity_id"
        and parent.id = "membership_payments"."sale_id"
        and parent.voided_at is null and parent.kind = 'individual' and ("membership_payments"."channel" = 'bank_transfer' or (parent.sold_by = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
          and parent.branch_id = "membership_payments"."office_id"))
      for share of parent
    )
    and exists (
      select 1 from public.tenant_settings gate
      where gate.tenant_id = "membership_payments"."tenant_id"
        and gate.category = 'pilot' and gate.key = 'new_sales'
        and gate.value->'enabled' = 'true'::jsonb
        and jsonb_typeof(gate.value->'revision') = 'number'
        and gate.value - 'enabled' - 'revision' = '{}'::jsonb
        and case when (gate.value->>'revision') ~ '^[1-9][0-9]{0,15}$'
          then (gate.value->>'revision')::numeric <= 9007199254740991
          else false end
      for share of gate
    ));
--> statement-breakpoint
CREATE POLICY "membership_cash_hand_ins_select" ON "membership_cash_hand_ins" AS PERMISSIVE FOR SELECT TO public USING ("membership_cash_hand_ins"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_cash_hand_ins"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_cash_hand_ins"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_cash_hand_ins"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    )
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_cash_hand_ins"."tenant_id"
        and parent.legal_entity_id = "membership_cash_hand_ins"."legal_entity_id"
        and parent.id = "membership_cash_hand_ins"."payment_id"
    ));
--> statement-breakpoint
CREATE POLICY "membership_cash_hand_ins_insert" ON "membership_cash_hand_ins" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("membership_cash_hand_ins"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_cash_hand_ins"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_cash_hand_ins"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_cash_hand_ins"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
      for share of actor
    )
    and (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'staff' and "membership_cash_hand_ins"."collector_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
      and "membership_cash_hand_ins"."office_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), ''))
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_cash_hand_ins"."tenant_id"
        and parent.legal_entity_id = "membership_cash_hand_ins"."legal_entity_id"
        and parent.id = "membership_cash_hand_ins"."payment_id"
        and parent.issued_at <= "membership_cash_hand_ins"."handed_in_at"
    )
    and exists (
          select 1 from public.branches office
          where office.tenant_id = "membership_cash_hand_ins".tenant_id
            and office.id = "membership_cash_hand_ins".office_id and office.is_active
          for share of office
        )
    and exists (
      select 1 from public."user" lead
      where lead.tenant_id = "membership_cash_hand_ins"."tenant_id" and lead.id = "membership_cash_hand_ins"."receiver_id"
        and lead.role = 'tenant_admin' and lead.branch_id = "membership_cash_hand_ins"."office_id"
      for share of lead
    ));
--> statement-breakpoint
CREATE POLICY "membership_payment_settlements_select" ON "membership_payment_settlements" AS PERMISSIVE FOR SELECT TO public USING ("membership_payment_settlements"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payment_settlements"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payment_settlements"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payment_settlements"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    )
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_payment_settlements"."tenant_id"
        and parent.legal_entity_id = "membership_payment_settlements"."legal_entity_id"
        and parent.id = "membership_payment_settlements"."payment_id"
    ));
--> statement-breakpoint
CREATE POLICY "membership_payment_settlements_insert" ON "membership_payment_settlements" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("membership_payment_settlements"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payment_settlements"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payment_settlements"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payment_settlements"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
      for share of actor
    )
    and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin') and "membership_payment_settlements"."verifier_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
    and "membership_payment_settlements"."issuer_id" <> nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_payment_settlements"."tenant_id"
        and parent.legal_entity_id = "membership_payment_settlements"."legal_entity_id"
        and parent.id = "membership_payment_settlements"."payment_id"
        and exists (
          select 1 from public.branches office
          where office.tenant_id = parent.tenant_id
            and office.id = parent.office_id and office.is_active
          for share of office
        )
        and parent.issued_at <= "membership_payment_settlements"."verified_at"
    )
    and "membership_payment_settlements"."channel" = 'cash' and exists (
      select 1 from public.membership_cash_hand_ins parent
      where parent.tenant_id = "membership_payment_settlements"."tenant_id"
        and parent.legal_entity_id = "membership_payment_settlements"."legal_entity_id"
        and parent.payment_id = "membership_payment_settlements"."payment_id"
        and parent.handed_in_at <= "membership_payment_settlements"."verified_at"
    ));
--> statement-breakpoint
CREATE POLICY "membership_payment_reconciliations_select" ON "membership_payment_reconciliations" AS PERMISSIVE FOR SELECT TO public USING ("membership_payment_reconciliations"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payment_reconciliations"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payment_reconciliations"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payment_reconciliations"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    )
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_payment_reconciliations"."tenant_id"
        and parent.legal_entity_id = "membership_payment_reconciliations"."legal_entity_id"
        and parent.id = "membership_payment_reconciliations"."payment_id"
    ));
--> statement-breakpoint
CREATE POLICY "membership_payment_reconciliations_insert" ON "membership_payment_reconciliations" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("membership_payment_reconciliations"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payment_reconciliations"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payment_reconciliations"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payment_reconciliations"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
      for share of actor
    )
    and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin') and "membership_payment_reconciliations"."recorded_by" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_payment_reconciliations"."tenant_id"
        and parent.legal_entity_id = "membership_payment_reconciliations"."legal_entity_id"
        and exists (
          select 1 from public.branches office
          where office.tenant_id = parent.tenant_id
            and office.id = parent.office_id and office.is_active
          for share of office
        )
        and parent.id = "membership_payment_reconciliations"."payment_id"
    )
    and exists (
      select 1 from public.membership_payment_settlements parent
      where parent.tenant_id = "membership_payment_reconciliations"."tenant_id"
        and parent.legal_entity_id = "membership_payment_reconciliations"."legal_entity_id"
        and parent.payment_id = "membership_payment_reconciliations"."payment_id"
        and parent.channel = 'cash'
        and parent.verified_at <= "membership_payment_reconciliations"."recorded_at"
    ));
--> statement-breakpoint
CREATE POLICY "membership_office_cash_closes_select" ON "membership_office_cash_closes" AS PERMISSIVE FOR SELECT TO public USING ("membership_office_cash_closes"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_office_cash_closes"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_office_cash_closes"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_office_cash_closes"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    )
    and (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin')
      and ("membership_office_cash_closes"."office_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '') or (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'admin' and nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '') is null))) and exists (
      select 1 from public.branches office
      where office.tenant_id = "membership_office_cash_closes"."tenant_id"
        and office.id = "membership_office_cash_closes"."office_id" and office.is_active
    ));
--> statement-breakpoint
CREATE POLICY "membership_office_cash_closes_insert" ON "membership_office_cash_closes" AS PERMISSIVE FOR INSERT TO public WITH CHECK (false);
--> statement-breakpoint
CREATE POLICY "membership_office_cash_close_items_select" ON "membership_office_cash_close_items" AS PERMISSIVE FOR SELECT TO public USING ("membership_office_cash_close_items"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_office_cash_close_items"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_office_cash_close_items"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_office_cash_close_items"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    )
    and exists (
      select 1 from public.membership_office_cash_closes parent
      where parent.tenant_id = "membership_office_cash_close_items"."tenant_id"
        and parent.legal_entity_id = "membership_office_cash_close_items"."legal_entity_id"
        and parent.office_id = "membership_office_cash_close_items"."office_id"
        and parent.business_date = "membership_office_cash_close_items"."business_date"
    ));
--> statement-breakpoint
CREATE POLICY "membership_office_cash_close_items_insert" ON "membership_office_cash_close_items" AS PERMISSIVE FOR INSERT TO public WITH CHECK (false);
--> statement-breakpoint
CREATE TABLE "membership_bank_accounts" (
	"tenant_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"account_ref" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "membership_bank_accounts_ref_uq" UNIQUE("tenant_id","account_ref"),
	CONSTRAINT "membership_bank_accounts_entity_uq" UNIQUE("tenant_id","legal_entity_id","account_ref"),
	CONSTRAINT "membership_bank_accounts_ref_ck" CHECK ("membership_bank_accounts"."account_ref" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$')
);
--> statement-breakpoint
ALTER TABLE "membership_bank_accounts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "membership_bank_statement_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"account_ref" text NOT NULL,
	"bank_transaction_id" text NOT NULL,
	"booked_on" date NOT NULL,
	"amount_mkd_minor" bigint NOT NULL,
	"payer_name" text NOT NULL,
	"transfer_reference" text NOT NULL,
	"recorder_id" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"reverses_item_id" uuid,
	CONSTRAINT "membership_bank_statement_items_transaction_uq" UNIQUE("tenant_id","account_ref","bank_transaction_id"),
	CONSTRAINT "membership_bank_statement_items_match_uq" UNIQUE("tenant_id","legal_entity_id","account_ref","bank_transaction_id","transfer_reference","amount_mkd_minor"),
	CONSTRAINT "membership_bank_statement_items_scope_uq" UNIQUE("tenant_id","legal_entity_id","account_ref","id","transfer_reference","amount_mkd_minor"),
	CONSTRAINT "membership_bank_statement_items_reversal_uq" UNIQUE("reverses_item_id"),
	CONSTRAINT "membership_bank_statement_items_facts_ck" CHECK (
      "membership_bank_statement_items"."amount_mkd_minor" > 0 and isfinite("membership_bank_statement_items"."booked_on") and isfinite("membership_bank_statement_items"."recorded_at")
      and "membership_bank_statement_items"."booked_on" <= ("membership_bank_statement_items"."recorded_at" at time zone 'Europe/Skopje')::date
      and "membership_bank_statement_items"."payer_name" = btrim("membership_bank_statement_items"."payer_name")
      and char_length("membership_bank_statement_items"."payer_name") between 1 and 160
      and "membership_bank_statement_items"."bank_transaction_id" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
      and "membership_bank_statement_items"."transfer_reference" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
      and ("membership_bank_statement_items"."reverses_item_id" is null or "membership_bank_statement_items"."reverses_item_id" <> "membership_bank_statement_items"."id")
    )
);
--> statement-breakpoint
ALTER TABLE "membership_bank_statement_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "membership_payments" ADD COLUMN "receiving_account_ref" text;
--> statement-breakpoint
ALTER TABLE "membership_bank_accounts" ADD CONSTRAINT "membership_bank_accounts_entity_fk" FOREIGN KEY ("tenant_id","legal_entity_id") REFERENCES "public"."legal_entities"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "membership_bank_statement_items" ADD CONSTRAINT "membership_bank_statement_items_account_fk" FOREIGN KEY ("tenant_id","legal_entity_id","account_ref") REFERENCES "public"."membership_bank_accounts"("tenant_id","legal_entity_id","account_ref") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "membership_bank_statement_items" ADD CONSTRAINT "membership_bank_statement_items_recorder_fk" FOREIGN KEY ("tenant_id","recorder_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "membership_bank_statement_items" ADD CONSTRAINT "membership_bank_statement_items_reversal_fk" FOREIGN KEY ("tenant_id","legal_entity_id","account_ref","reverses_item_id","transfer_reference","amount_mkd_minor") REFERENCES "public"."membership_bank_statement_items"("tenant_id","legal_entity_id","account_ref","id","transfer_reference","amount_mkd_minor") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "membership_payments" ADD CONSTRAINT "membership_payments_bank_account_uq" UNIQUE("tenant_id","legal_entity_id","id","receiving_account_ref");
--> statement-breakpoint
ALTER TABLE "membership_payment_settlements" ADD CONSTRAINT "membership_payment_settlements_bank_account_fk" FOREIGN KEY ("tenant_id","legal_entity_id","payment_id","statement_account_ref") REFERENCES "public"."membership_payments"("tenant_id","legal_entity_id","id","receiving_account_ref") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "membership_payment_settlements" ADD CONSTRAINT "membership_payment_settlements_bank_item_fk" FOREIGN KEY ("tenant_id","legal_entity_id","statement_account_ref","statement_item_ref","transfer_reference","amount_mkd_minor") REFERENCES "public"."membership_bank_statement_items"("tenant_id","legal_entity_id","account_ref","bank_transaction_id","transfer_reference","amount_mkd_minor") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "membership_payments" ADD CONSTRAINT "membership_payments_bank_account_fk" FOREIGN KEY ("tenant_id","legal_entity_id","receiving_account_ref") REFERENCES "public"."membership_bank_accounts"("tenant_id","legal_entity_id","account_ref") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "membership_payments" ADD CONSTRAINT "membership_payments_bank_account_ck" CHECK (("membership_payments"."channel" = 'bank_transfer') = ("membership_payments"."receiving_account_ref" is not null));
--> statement-breakpoint
CREATE POLICY "membership_bank_accounts_select" ON "membership_bank_accounts" AS PERMISSIVE FOR SELECT TO public USING ("membership_bank_accounts"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
        and "membership_bank_accounts"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
        and pg_catalog.btrim("membership_bank_accounts"."tenant_id") <> ''
        and exists (
          select 1 from public."user" actor
          where actor.tenant_id = "membership_bank_accounts"."tenant_id"
            and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
            and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
            and actor.role in ('admin', 'tenant_admin')
            and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
        ));
--> statement-breakpoint
CREATE POLICY "membership_bank_statement_items_select" ON "membership_bank_statement_items" AS PERMISSIVE FOR SELECT TO public USING ("membership_bank_statement_items"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
  and "membership_bank_statement_items"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
  and pg_catalog.btrim("membership_bank_statement_items"."tenant_id") <> ''
  and exists (
    select 1 from public."user" actor
    where actor.tenant_id = "membership_bank_statement_items"."tenant_id"
      and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
      and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
      and actor.role in ('admin', 'tenant_admin')
      and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
  ));
--> statement-breakpoint
CREATE POLICY "membership_bank_statement_items_insert" ON "membership_bank_statement_items" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("membership_bank_statement_items"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
  and "membership_bank_statement_items"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
  and pg_catalog.btrim("membership_bank_statement_items"."tenant_id") <> ''
  and exists (
    select 1 from public."user" actor
    where actor.tenant_id = "membership_bank_statement_items"."tenant_id"
      and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
      and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
      and actor.role in ('admin', 'tenant_admin')
      and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
  )
        and "membership_bank_statement_items"."recorder_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and exists (
          select 1 from public.membership_bank_accounts account
          where account.tenant_id = "membership_bank_statement_items"."tenant_id"
            and account.legal_entity_id = "membership_bank_statement_items"."legal_entity_id"
            and account.account_ref = "membership_bank_statement_items"."account_ref"
            and (account.active or "membership_bank_statement_items"."reverses_item_id" is not null)
        ));
--> statement-breakpoint
ALTER POLICY "membership_payment_settlements_insert" ON "membership_payment_settlements" TO public WITH CHECK ("membership_payment_settlements"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payment_settlements"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payment_settlements"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payment_settlements"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
      for share of actor
    )
    and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin') and "membership_payment_settlements"."verifier_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
    and "membership_payment_settlements"."issuer_id" <> nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_payment_settlements"."tenant_id"
        and parent.legal_entity_id = "membership_payment_settlements"."legal_entity_id"
        and parent.id = "membership_payment_settlements"."payment_id"
        and (parent.channel = 'bank_transfer' or exists (
          select 1 from public.branches office
          where office.tenant_id = parent.tenant_id
            and office.id = parent.office_id and office.is_active
          for share of office
        ))
        and parent.issued_at <= "membership_payment_settlements"."verified_at"
    )
    and ("membership_payment_settlements"."channel" = 'bank_transfer' or exists (
      select 1 from public.membership_cash_hand_ins parent
      where parent.tenant_id = "membership_payment_settlements"."tenant_id"
        and parent.legal_entity_id = "membership_payment_settlements"."legal_entity_id"
        and parent.payment_id = "membership_payment_settlements"."payment_id"
        and parent.handed_in_at <= "membership_payment_settlements"."verified_at"
    )));
--> statement-breakpoint
ALTER POLICY "membership_payments_insert" ON "membership_payments" TO public WITH CHECK ("membership_payments"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payments"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payments"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payments"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
      for share of actor
    )
    and "membership_payments"."issuer_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
    and (("membership_payments"."channel" = 'cash' and (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'staff' and "membership_payments"."issuer_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
      and "membership_payments"."office_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')) and exists (
      select 1 from public.branches office
      where office.tenant_id = "membership_payments"."tenant_id"
        and office.id = "membership_payments"."office_id" and office.is_active
      for share of office
    )) or ("membership_payments"."channel" = 'bank_transfer' and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin')))
    and exists (
      select 1 from public.membership_sales parent
      where parent.tenant_id = "membership_payments"."tenant_id"
        and parent.legal_entity_id = "membership_payments"."legal_entity_id"
        and parent.id = "membership_payments"."sale_id"
        and parent.voided_at is null and parent.kind = 'individual' and ("membership_payments"."channel" = 'bank_transfer' or (parent.sold_by = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
          and parent.branch_id = "membership_payments"."office_id"))
      for share of parent
    )
    and ("membership_payments"."channel" = 'cash' or exists (
      select 1 from public.membership_bank_accounts account
      where account.tenant_id = "membership_payments"."tenant_id"
        and account.legal_entity_id = "membership_payments"."legal_entity_id"
        and account.account_ref = "membership_payments"."receiving_account_ref" and account.active
    ))
    and exists (
      select 1 from public.tenant_settings gate
      where gate.tenant_id = "membership_payments"."tenant_id"
        and gate.category = 'pilot' and gate.key = 'new_sales'
        and gate.value->'enabled' = 'true'::jsonb
        and jsonb_typeof(gate.value->'revision') = 'number'
        and gate.value - 'enabled' - 'revision' = '{}'::jsonb
        and case when (gate.value->>'revision') ~ '^[1-9][0-9]{0,15}$'
          then (gate.value->>'revision')::numeric <= 9007199254740991
          else false end
      for share of gate
    ));
--> statement-breakpoint
-- Account retirement and new bank facts serialize on the registered tenant/account key.
CREATE FUNCTION public.membership_bank_account_admission_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  target_account_ref text;
BEGIN
  IF TG_TABLE_NAME = 'membership_bank_accounts' THEN
    IF TG_OP = 'DELETE' OR (NEW.tenant_id, NEW.legal_entity_id, NEW.account_ref)
       IS DISTINCT FROM (OLD.tenant_id, OLD.legal_entity_id, OLD.account_ref) THEN
      RAISE check_violation USING CONSTRAINT = 'membership_bank_account_identity_guard';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'wp08:bank-account:' || OLD.tenant_id || ':' || OLD.account_ref, 0
    ));
    RETURN NEW;
  END IF;

  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE check_violation USING CONSTRAINT = 'membership_bank_account_isolation_guard';
  END IF;
  IF TG_TABLE_NAME = 'membership_bank_statement_items' THEN
    -- A qualifying reversal refers to historical evidence even after retirement.
    IF NEW.reverses_item_id IS NOT NULL THEN RETURN NEW; END IF;
    target_account_ref := NEW.account_ref;
  ELSE
    target_account_ref := NEW.receiving_account_ref;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    'wp08:bank-account:' || NEW.tenant_id || ':' || target_account_ref, 0
  ));
  IF NOT EXISTS (
    SELECT 1 FROM public.membership_bank_accounts account
    WHERE account.tenant_id = NEW.tenant_id AND account.legal_entity_id = NEW.legal_entity_id
      AND account.account_ref = target_account_ref AND account.active
  ) THEN
    RAISE check_violation USING CONSTRAINT = 'membership_bank_account_inactive_guard';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.membership_bank_account_admission_guard() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER membership_bank_account_before_change
BEFORE UPDATE OR DELETE ON public.membership_bank_accounts
FOR EACH ROW EXECUTE FUNCTION public.membership_bank_account_admission_guard();
--> statement-breakpoint
CREATE TRIGGER membership_bank_account_before_invoice
BEFORE INSERT ON public.membership_payments
FOR EACH ROW WHEN (NEW.channel = 'bank_transfer')
EXECUTE FUNCTION public.membership_bank_account_admission_guard();
--> statement-breakpoint
CREATE TRIGGER membership_bank_account_before_statement
BEFORE INSERT ON public.membership_bank_statement_items
FOR EACH ROW EXECUTE FUNCTION public.membership_bank_account_admission_guard();
--> statement-breakpoint
-- A reversal and a verifier use the same transaction lock and read again in a separate
-- READ COMMITTED statement after waiting. These invoker guards do not grant access.
CREATE FUNCTION public.membership_bank_statement_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  original public.membership_bank_statement_items%ROWTYPE;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed'
     OR NEW.recorder_id IS DISTINCT FROM nullif(current_setting('app.current_actor_id', true), '')
     OR NOT EXISTS (
       SELECT 1 FROM public."user" actor
       WHERE actor.tenant_id = NEW.tenant_id AND actor.id = NEW.recorder_id
         AND actor.role = nullif(current_setting('app.current_actor_role', true), '')
         AND actor.role IN ('admin', 'tenant_admin')
         AND actor.branch_id IS NOT DISTINCT FROM nullif(current_setting('app.current_actor_branch_id', true), '')
       FOR SHARE OF actor
     ) THEN
    RAISE check_violation USING CONSTRAINT = 'membership_bank_statement_recorder_guard';
  END IF;

  IF NEW.reverses_item_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'wp08:bank-credit:' || NEW.tenant_id || ':' || NEW.reverses_item_id::text, 0
    ));
    SELECT * INTO original FROM public.membership_bank_statement_items item
    WHERE item.tenant_id = NEW.tenant_id AND item.legal_entity_id = NEW.legal_entity_id
      AND item.account_ref = NEW.account_ref AND item.id = NEW.reverses_item_id;
    IF NOT FOUND OR original.reverses_item_id IS NOT NULL
       OR original.amount_mkd_minor <> NEW.amount_mkd_minor
       OR original.transfer_reference <> NEW.transfer_reference
       OR NEW.booked_on < original.booked_on THEN
      RAISE check_violation USING CONSTRAINT = 'membership_bank_statement_reversal_guard';
    END IF;
  END IF;
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.membership_bank_statement_guard() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER membership_bank_statement_before_insert
BEFORE INSERT ON public.membership_bank_statement_items
FOR EACH ROW EXECUTE FUNCTION public.membership_bank_statement_guard();
--> statement-breakpoint
CREATE TRIGGER membership_bank_statement_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON public.membership_bank_statement_items
FOR EACH STATEMENT EXECUTE FUNCTION public.membership_port_reject_mutation_fn();
--> statement-breakpoint
CREATE FUNCTION public.membership_bank_settlement_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  credit_id uuid;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE check_violation USING CONSTRAINT = 'membership_bank_settlement_isolation_guard';
  END IF;
  SELECT item.id INTO credit_id FROM public.membership_bank_statement_items item
  WHERE item.tenant_id = NEW.tenant_id AND item.legal_entity_id = NEW.legal_entity_id
    AND item.account_ref = NEW.statement_account_ref
    AND item.bank_transaction_id = NEW.statement_item_ref;

  IF credit_id IS NULL THEN
    RAISE check_violation USING CONSTRAINT = 'membership_bank_settlement_credit_guard';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'wp08:bank-credit:' || NEW.tenant_id || ':' || credit_id::text, 0
  ));
  IF NOT EXISTS (
    SELECT 1 FROM public.membership_bank_statement_items credit
    JOIN public.membership_payments invoice
      ON invoice.tenant_id = credit.tenant_id
      AND invoice.legal_entity_id = credit.legal_entity_id
      AND invoice.receiving_account_ref = credit.account_ref
      AND invoice.transfer_reference = credit.transfer_reference
      AND invoice.amount_mkd_minor = credit.amount_mkd_minor
    WHERE credit.tenant_id = NEW.tenant_id AND credit.legal_entity_id = NEW.legal_entity_id
      AND credit.id = credit_id AND credit.reverses_item_id IS NULL
      AND credit.recorder_id <> NEW.verifier_id
      AND invoice.id = NEW.payment_id AND invoice.channel = 'bank_transfer'
      AND invoice.issuer_id <> NEW.verifier_id
      AND NOT EXISTS (
        SELECT 1 FROM public.membership_bank_statement_items reversal
        WHERE reversal.tenant_id = credit.tenant_id
          AND reversal.legal_entity_id = credit.legal_entity_id
          AND reversal.account_ref = credit.account_ref
          AND reversal.reverses_item_id = credit.id
      )
  ) THEN
    RAISE check_violation USING CONSTRAINT = 'membership_bank_settlement_credit_guard';
  END IF;
  NEW.verified_at := clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.membership_bank_settlement_guard() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER membership_bank_settlement_before_insert
BEFORE INSERT ON public.membership_payment_settlements
FOR EACH ROW WHEN (NEW.channel = 'bank_transfer')
EXECUTE FUNCTION public.membership_bank_settlement_guard();
--> statement-breakpoint
CREATE TABLE "membership_cash_close_variances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"office_id" text NOT NULL,
	"business_date" date NOT NULL,
	"recorded_by" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"operation_key" text NOT NULL,
	"policy_version" integer NOT NULL,
	"collected_amount_mkd_minor" bigint NOT NULL,
	"deposited_amount_mkd_minor" bigint NOT NULL,
	CONSTRAINT "membership_cash_close_variances_operation_uq" UNIQUE("tenant_id","legal_entity_id","office_id","business_date","recorded_by","operation_key"),
	CONSTRAINT "membership_cash_close_variances_facts_ck" CHECK (isfinite("membership_cash_close_variances"."business_date") and isfinite("membership_cash_close_variances"."recorded_at")
        and "membership_cash_close_variances"."policy_version" > 0 and length(btrim("membership_cash_close_variances"."operation_key")) between 1 and 255
        and "membership_cash_close_variances"."collected_amount_mkd_minor" >= 0
        and "membership_cash_close_variances"."collected_amount_mkd_minor" <> "membership_cash_close_variances"."deposited_amount_mkd_minor")
);
--> statement-breakpoint
ALTER TABLE "membership_cash_close_variances" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "membership_cash_deposit_verifications" (
	"deposit_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"recorder_id" text NOT NULL,
	"verifier_id" text NOT NULL,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "membership_cash_deposit_verifications_distinct_ck" CHECK ("membership_cash_deposit_verifications"."recorder_id" <> "membership_cash_deposit_verifications"."verifier_id" and isfinite("membership_cash_deposit_verifications"."verified_at"))
);
--> statement-breakpoint
ALTER TABLE "membership_cash_deposit_verifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "membership_cash_deposits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"legal_entity_id" text NOT NULL,
	"office_id" text NOT NULL,
	"business_date" date NOT NULL,
	"deposited_on" date NOT NULL,
	"bank" text NOT NULL,
	"slip_number" text NOT NULL,
	"amount_mkd_minor" bigint NOT NULL,
	"recorder_id" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reverses_id" uuid,
	"replaces_id" uuid,
	CONSTRAINT "membership_cash_deposits_replacement_uq" UNIQUE("replaces_id"),
	CONSTRAINT "membership_cash_deposits_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "membership_cash_deposits_reversal_uq" UNIQUE("reverses_id"),
	CONSTRAINT "membership_cash_deposits_scope_uq" UNIQUE("tenant_id","id","recorder_id"),
	CONSTRAINT "membership_cash_deposits_facts_ck" CHECK (isfinite("membership_cash_deposits"."business_date") and isfinite("membership_cash_deposits"."deposited_on")
        and isfinite("membership_cash_deposits"."recorded_at") and "membership_cash_deposits"."amount_mkd_minor" > 0
        and ("membership_cash_deposits"."replaces_id" is not null or "membership_cash_deposits"."deposited_on" >= "membership_cash_deposits"."business_date")
        and ("membership_cash_deposits"."reverses_id" is null or "membership_cash_deposits"."replaces_id" is null)
        and "membership_cash_deposits"."bank" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
        and "membership_cash_deposits"."slip_number" ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$')
);
--> statement-breakpoint
ALTER TABLE "membership_cash_deposits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "membership_office_cash_closes" ADD COLUMN "policy_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_cash_close_variances" ADD CONSTRAINT "membership_cash_close_variances_office_fk" FOREIGN KEY ("tenant_id","office_id") REFERENCES "public"."branches"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_cash_close_variances" ADD CONSTRAINT "membership_cash_close_variances_entity_fk" FOREIGN KEY ("tenant_id","legal_entity_id") REFERENCES "public"."legal_entities"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_cash_close_variances" ADD CONSTRAINT "membership_cash_close_variances_actor_fk" FOREIGN KEY ("tenant_id","recorded_by") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_cash_deposit_verifications" ADD CONSTRAINT "membership_cash_deposit_verifications_deposit_fk" FOREIGN KEY ("tenant_id","deposit_id","recorder_id") REFERENCES "public"."membership_cash_deposits"("tenant_id","id","recorder_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_cash_deposit_verifications" ADD CONSTRAINT "membership_cash_deposit_verifications_actor_fk" FOREIGN KEY ("tenant_id","verifier_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_cash_deposits" ADD CONSTRAINT "membership_cash_deposits_reverses_fk" FOREIGN KEY ("tenant_id","reverses_id") REFERENCES "public"."membership_cash_deposits"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "membership_cash_deposits" ADD CONSTRAINT "membership_cash_deposits_replaces_fk" FOREIGN KEY ("tenant_id","replaces_id") REFERENCES "public"."membership_cash_deposits"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "membership_cash_deposits_slip_uq" ON "membership_cash_deposits" USING btree ("tenant_id","bank","slip_number") WHERE "membership_cash_deposits"."replaces_id" is null;--> statement-breakpoint
ALTER TABLE "membership_cash_deposits" ADD CONSTRAINT "membership_cash_deposits_office_fk" FOREIGN KEY ("tenant_id","office_id") REFERENCES "public"."branches"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_cash_deposits" ADD CONSTRAINT "membership_cash_deposits_entity_fk" FOREIGN KEY ("tenant_id","legal_entity_id") REFERENCES "public"."legal_entities"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_cash_deposits" ADD CONSTRAINT "membership_cash_deposits_recorder_fk" FOREIGN KEY ("tenant_id","recorder_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "membership_cash_office_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"operation" text NOT NULL,
	"input" jsonb,
	"result" jsonb NOT NULL,
	CONSTRAINT "membership_cash_office_requests_facts_ck" CHECK ("membership_cash_office_requests"."operation" in ('deposit', 'verify', 'close')
        and "membership_cash_office_requests"."input" is null and jsonb_typeof("membership_cash_office_requests"."result") = 'object')
);
--> statement-breakpoint
ALTER TABLE "membership_cash_office_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "membership_cash_office_requests" ADD CONSTRAINT "membership_cash_office_requests_actor_fk" FOREIGN KEY ("tenant_id","actor_id") REFERENCES "public"."user"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
DO $$
DECLARE
  relation_name text;
  relation_id pg_catalog.oid;
  table_privileges CONSTANT text := 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'
    || CASE WHEN pg_catalog.current_setting('server_version_num')::int >= 170000
      THEN ', MAINTAIN' ELSE '' END;
  table_owner pg_catalog.oid;
  target_role name;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY[
    'membership_payments',
    'membership_cash_hand_ins',
    'membership_payment_settlements',
    'membership_payment_reconciliations',
    'membership_office_cash_closes',
    'membership_office_cash_close_items',
    'membership_bank_accounts',
    'membership_bank_statement_items',
    'membership_cash_deposits',
    'membership_cash_deposit_verifications',
    'membership_cash_close_variances',
    'membership_cash_office_requests'
  ]
  LOOP
    relation_id := pg_catalog.to_regclass(pg_catalog.format('public.%I', relation_name));
    EXECUTE pg_catalog.format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', relation_name);
    EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', relation_name);

    SELECT relowner INTO STRICT table_owner FROM pg_catalog.pg_class WHERE oid = relation_id;

    FOR target_role IN
      SELECT DISTINCT grantee_role.rolname
      FROM pg_catalog.pg_class AS relation
      CROSS JOIN LATERAL pg_catalog.aclexplode(relation.relacl) AS acl
      JOIN pg_catalog.pg_roles AS grantee_role ON grantee_role.oid = acl.grantee
      WHERE relation.oid = relation_id AND acl.grantee <> table_owner
    LOOP
      EXECUTE pg_catalog.format(
        'REVOKE ALL ON TABLE public.%I FROM %I', relation_name, target_role
      );
    END LOOP;

    FOR target_role IN
      WITH RECURSIVE application_roles(role_oid) AS (
        SELECT oid FROM pg_catalog.pg_roles
        WHERE rolname IN ('anon', 'authenticated', 'service_role', 'interdomestik_runtime_rls')
        UNION
        SELECT membership.member
        FROM pg_catalog.pg_auth_members AS membership
        JOIN application_roles AS parent ON parent.role_oid = membership.roleid
        -- A CREATEROLE owner's automatic ADMIN-only membership conveys no role access.
        WHERE membership.inherit_option OR membership.set_option
      ), settable_roles(role_oid) AS (
        SELECT role_oid FROM application_roles
        UNION
        SELECT membership.roleid
        FROM pg_catalog.pg_auth_members AS membership
        JOIN settable_roles AS member ON member.role_oid = membership.member
        WHERE membership.set_option
      )
      SELECT roles.rolname
      FROM settable_roles JOIN pg_catalog.pg_roles AS roles ON roles.oid = settable_roles.role_oid
    LOOP
      IF pg_catalog.has_table_privilege(target_role, relation_id, table_privileges)
        OR pg_catalog.has_any_column_privilege(
        target_role, relation_id, 'SELECT, INSERT, UPDATE, REFERENCES'
      ) OR pg_catalog.pg_has_role(target_role, table_owner, 'USAGE') THEN
        RAISE EXCEPTION 'Dormant payment relation % has effective privileges for %', relation_name, target_role;
      END IF;
    END LOOP;
  END LOOP;
END;
$$;
--> statement-breakpoint
-- Supplemental statements for the unmerged 0125 migration.
-- Place after the new Drizzle-owned tables and after revoking default grants
-- on the existing payment facts. The provisioner remains the sole runtime grant writer.
DO $office_cash_role$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_catalog.pg_roles WHERE rolname = 'interdomestik_wp08_cash_close'
  ) THEN
    CREATE ROLE interdomestik_wp08_cash_close NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (
    SELECT FROM pg_catalog.pg_roles WHERE rolname = 'interdomestik_wp08_cash_close'
      AND (rolcanlogin OR rolinherit OR rolbypassrls OR rolsuper OR rolcreaterole
        OR rolcreatedb OR rolreplication)
  ) THEN
    RAISE EXCEPTION 'WP-08 office cash capability role has unexpected authority';
  END IF;
END;
$office_cash_role$;
--> statement-breakpoint
GRANT USAGE, CREATE ON SCHEMA public TO interdomestik_wp08_cash_close;
--> statement-breakpoint
GRANT SELECT (tenant_id, id, role, branch_id) ON public."user" TO interdomestik_wp08_cash_close;
--> statement-breakpoint
GRANT SELECT (tenant_id, id, is_active) ON public.branches, public.legal_entities
  TO interdomestik_wp08_cash_close;
--> statement-breakpoint
GRANT SELECT (tenant_id, category, key, value) ON public.tenant_settings
  TO interdomestik_wp08_cash_close;
--> statement-breakpoint
GRANT SELECT (tenant_id, legal_entity_id, id, office_id, issuer_id, channel, amount_mkd_minor, issued_at)
  ON public.membership_payments TO interdomestik_wp08_cash_close;
--> statement-breakpoint
GRANT SELECT (tenant_id, legal_entity_id, payment_id, handed_in_at)
  ON public.membership_cash_hand_ins TO interdomestik_wp08_cash_close;
--> statement-breakpoint
GRANT SELECT (tenant_id, legal_entity_id, payment_id, verified_at)
  ON public.membership_payment_settlements TO interdomestik_wp08_cash_close;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.membership_office_cash_closes, public.membership_office_cash_close_items,
  public.membership_cash_deposits, public.membership_cash_deposit_verifications,
  public.membership_cash_close_variances TO interdomestik_wp08_cash_close;
--> statement-breakpoint
GRANT INSERT (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
  ON public.audit_log TO interdomestik_wp08_cash_close;
--> statement-breakpoint
-- The existing office-close visibility checks remain applicable to ordinary readers.
-- This read lets the collection trigger determine whether its own office day is closed.
CREATE POLICY wp08_cash_closed_day_capability ON public.membership_office_cash_closes
  FOR SELECT TO interdomestik_wp08_cash_close USING (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')
    AND tenant_id = nullif(current_setting('app.current_access_tenant_id', true), '')
    AND office_id = nullif(current_setting('app.current_actor_branch_id', true), '')
  );
--> statement-breakpoint
CREATE POLICY wp08_cash_close_write_capability ON public.membership_office_cash_closes
  FOR INSERT TO interdomestik_wp08_cash_close WITH CHECK (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')
    AND tenant_id = nullif(current_setting('app.current_access_tenant_id', true), '')
    AND closed_by = nullif(current_setting('app.current_actor_id', true), '')
  );
--> statement-breakpoint
CREATE POLICY wp08_cash_close_item_write_capability ON public.membership_office_cash_close_items
  FOR INSERT TO interdomestik_wp08_cash_close WITH CHECK (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')
    AND tenant_id = nullif(current_setting('app.current_access_tenant_id', true), '')
  );
--> statement-breakpoint
CREATE POLICY wp08_cash_deposit_capability ON public.membership_cash_deposits
  FOR ALL TO interdomestik_wp08_cash_close USING (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')
    AND tenant_id = nullif(current_setting('app.current_access_tenant_id', true), '')
  ) WITH CHECK (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')
    AND tenant_id = nullif(current_setting('app.current_access_tenant_id', true), '')
    AND recorder_id = nullif(current_setting('app.current_actor_id', true), '')
  );
--> statement-breakpoint
CREATE POLICY wp08_cash_deposit_verification_capability ON public.membership_cash_deposit_verifications
  FOR ALL TO interdomestik_wp08_cash_close USING (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')
    AND tenant_id = nullif(current_setting('app.current_access_tenant_id', true), '')
  ) WITH CHECK (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')
    AND tenant_id = nullif(current_setting('app.current_access_tenant_id', true), '')
    AND verifier_id = nullif(current_setting('app.current_actor_id', true), '')
  );
--> statement-breakpoint
CREATE POLICY wp08_cash_variance_capability ON public.membership_cash_close_variances
  FOR ALL TO interdomestik_wp08_cash_close USING (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')
    AND tenant_id = nullif(current_setting('app.current_access_tenant_id', true), '')
  ) WITH CHECK (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')
    AND tenant_id = nullif(current_setting('app.current_access_tenant_id', true), '')
    AND recorded_by = nullif(current_setting('app.current_actor_id', true), '')
  );
--> statement-breakpoint
CREATE FUNCTION public.wp08_cash_lock_office(tenant text, office text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $office_lock$
BEGIN
  IF tenant IS NULL OR office IS NULL OR current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid membership cash transaction scope';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'wp08:cash-office:' || jsonb_build_array(tenant, office)::text, 0
  ));
END;
$office_lock$;
--> statement-breakpoint
CREATE FUNCTION public.wp08_cash_finance_actor(tenant text, entity text, office text)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $finance_actor$
DECLARE
  actor text := nullif(current_setting('app.current_actor_id', true), '');
  actor_role text := nullif(current_setting('app.current_actor_role', true), '');
  actor_office text := nullif(current_setting('app.current_actor_branch_id', true), '');
BEGIN
  IF actor IS NULL OR actor_role IS NULL OR actor_role NOT IN ('admin', 'tenant_admin')
    OR tenant IS DISTINCT FROM nullif(current_setting('app.current_tenant_id', true), '')
    OR tenant IS DISTINCT FROM nullif(current_setting('app.current_access_tenant_id', true), '')
    OR (actor_office IS DISTINCT FROM office AND NOT (actor_role = 'admin' AND actor_office IS NULL))
    OR NOT EXISTS (
      SELECT FROM public."user" u WHERE u.tenant_id = tenant AND u.id = actor
        AND u.role = actor_role AND u.branch_id IS NOT DISTINCT FROM actor_office
      FOR SHARE OF u
    )
    OR NOT EXISTS (
      SELECT FROM public.branches b WHERE b.tenant_id = tenant AND b.id = office AND b.is_active
      FOR SHARE OF b
    )
    OR NOT EXISTS (
      SELECT FROM public.legal_entities e WHERE e.tenant_id = tenant AND e.id = entity
        AND e.is_active
      FOR SHARE OF e
    ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Membership cash operation refused';
  END IF;
  RETURN actor;
END;
$finance_actor$;
--> statement-breakpoint
-- These are lock-only privileges. No code run by the capability updates the source rows.
GRANT UPDATE ("updatedAt") ON public."user" TO interdomestik_wp08_cash_close;
--> statement-breakpoint
GRANT UPDATE (updated_at) ON public.branches, public.legal_entities, public.tenant_settings
  TO interdomestik_wp08_cash_close;
--> statement-breakpoint
CREATE FUNCTION public.wp08_cash_require_open_day(tenant text, office text, day date)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $open_day$
BEGIN
  IF EXISTS (
    SELECT FROM public.membership_office_cash_closes c
      WHERE c.tenant_id = tenant AND c.office_id = office AND c.business_date = day
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Membership cash day has closed';
  END IF;
END;
$open_day$;
--> statement-breakpoint
CREATE FUNCTION public.wp08_cash_audit(tenant text, actor text, office text, event text, fact_id uuid)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $cash_audit$
  INSERT INTO public.audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (event || ':' || fact_id::text, tenant, actor,
    nullif(current_setting('app.current_actor_role', true), ''), event,
    'membership_office_cash', fact_id::text, jsonb_build_object('officeId', office));
$cash_audit$;
--> statement-breakpoint
CREATE FUNCTION public.record_membership_cash_deposit(
  entity text, office text, office_day date, deposited_on date,
  bank_code text, slip_no text, minor bigint, original_id uuid, replacement_of uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on AS $cash_deposit$
DECLARE
  tenant text := nullif(current_setting('app.current_tenant_id', true), '');
  actor text;
  original public.membership_cash_deposits%ROWTYPE;
  stored public.membership_cash_deposits%ROWTYPE;
  fact_id uuid;
  local_day date;
BEGIN
  IF original_id IS NOT NULL AND replacement_of IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid membership cash correction';
  END IF;
  IF original_id IS NOT NULL OR replacement_of IS NOT NULL THEN
    SELECT d.* INTO original FROM public.membership_cash_deposits d
      WHERE d.tenant_id = tenant AND d.id = coalesce(original_id, replacement_of)
        AND d.reverses_id IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Membership cash operation refused';
    END IF;
    bank_code := original.bank;
    IF original_id IS NOT NULL THEN
      entity := original.legal_entity_id;
      office := original.office_id;
      office_day := original.business_date;
      minor := original.amount_mkd_minor;
    ELSE
      slip_no := original.slip_number;
    END IF;
  END IF;

  IF replacement_of IS NULL OR office IS NULL OR office = original.office_id THEN
    PERFORM public.wp08_cash_lock_office(tenant, office);
  ELSE
    -- Both scopes are immutable or exact input. Acquire the pair in one order.
    PERFORM public.wp08_cash_lock_office(tenant, least(original.office_id, office));
    PERFORM public.wp08_cash_lock_office(tenant, greatest(original.office_id, office));
  END IF;
  actor := public.wp08_cash_finance_actor(tenant, entity, office);

  IF replacement_of IS NOT NULL THEN
    PERFORM public.wp08_cash_finance_actor(tenant, original.legal_entity_id, original.office_id);
    IF NOT EXISTS (
      SELECT FROM public.membership_cash_deposits correction
      JOIN public.membership_cash_deposit_verifications v
        ON v.tenant_id = correction.tenant_id AND v.deposit_id = correction.id
      WHERE correction.tenant_id = tenant AND correction.reverses_id = replacement_of
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Membership cash correction awaits verification';
    END IF;
  END IF;
  local_day := (clock_timestamp() AT TIME ZONE 'Europe/Skopje')::date;
  bank_code := lower(bank_code);
  slip_no := upper(slip_no);

  -- A replay returns its original identity without opening a closed day.
  SELECT d.* INTO stored FROM public.membership_cash_deposits d
    WHERE d.tenant_id = tenant AND d.bank = bank_code AND d.slip_number = slip_no
      AND d.legal_entity_id = entity AND d.office_id = office
      AND d.replaces_id IS NOT DISTINCT FROM replacement_of;
  IF FOUND THEN
    IF stored.recorder_id = actor
      AND stored.amount_mkd_minor = minor AND stored.reverses_id IS NOT DISTINCT FROM original_id
      AND (original_id IS NOT NULL OR (stored.business_date = office_day AND stored.deposited_on = deposited_on)) THEN
      RETURN stored.id;
    END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Membership cash deposit already recorded';
  END IF;

  IF original_id IS NOT NULL THEN
    deposited_on := local_day;
    -- Record a late correction on the current open day. A closed snapshot is immutable.
    IF EXISTS (
      SELECT FROM public.membership_office_cash_closes c
      WHERE c.tenant_id = tenant AND c.legal_entity_id = entity AND c.office_id = office
        AND c.business_date = office_day
    ) THEN
      office_day := local_day;
    END IF;
  END IF;
  IF office_day IS NULL OR NOT isfinite(office_day) OR office_day > local_day
    OR deposited_on IS NULL OR NOT isfinite(deposited_on) OR deposited_on > local_day THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid membership cash date';
  END IF;
  PERFORM public.wp08_cash_require_open_day(tenant, office, office_day);
  INSERT INTO public.membership_cash_deposits (
    tenant_id, legal_entity_id, office_id, business_date, deposited_on,
    bank, slip_number, amount_mkd_minor, recorder_id, recorded_at, reverses_id, replaces_id
  ) VALUES (tenant, entity, office, office_day, deposited_on,
    bank_code, slip_no, minor, actor, clock_timestamp(), original_id, replacement_of)
  RETURNING id INTO fact_id;
  PERFORM public.wp08_cash_audit(tenant, actor, office, 'membership.cash_deposit_recorded', fact_id);
  RETURN fact_id;
END;
$cash_deposit$;
--> statement-breakpoint
CREATE FUNCTION public.verify_membership_cash_deposit(target uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
SET row_security = on AS $cash_deposit_verify$
DECLARE
  tenant text := nullif(current_setting('app.current_tenant_id', true), '');
  deposit public.membership_cash_deposits%ROWTYPE;
  actor text;
  prior_verifier text;
BEGIN
  SELECT d.* INTO deposit FROM public.membership_cash_deposits d
    WHERE d.tenant_id = tenant AND d.id = target;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Membership cash operation refused';
  END IF;
  PERFORM public.wp08_cash_lock_office(tenant, deposit.office_id);
  actor := public.wp08_cash_finance_actor(tenant, deposit.legal_entity_id, deposit.office_id);
  IF actor = deposit.recorder_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Membership cash operation refused';
  END IF;
  SELECT v.verifier_id INTO prior_verifier FROM public.membership_cash_deposit_verifications v
    WHERE v.tenant_id = tenant AND v.deposit_id = target;
  IF FOUND THEN
    IF prior_verifier = actor THEN RETURN target; END IF;
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Membership cash deposit already verified';
  END IF;

  IF deposit.reverses_id IS NULL AND EXISTS (
    SELECT FROM public.membership_cash_deposits correction
    WHERE correction.tenant_id = tenant AND correction.reverses_id = target
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Membership cash deposit has a correction';
  END IF;

  PERFORM public.wp08_cash_require_open_day(tenant, deposit.office_id, deposit.business_date);
  INSERT INTO public.membership_cash_deposit_verifications (
    deposit_id, tenant_id, recorder_id, verifier_id, verified_at
  ) VALUES (target, tenant, deposit.recorder_id, actor, clock_timestamp());
  PERFORM public.wp08_cash_audit(tenant, actor, deposit.office_id, 'membership.cash_deposit_verified', target);
  RETURN target;
END;
$cash_deposit_verify$;
--> statement-breakpoint
CREATE FUNCTION public.wp08_cash_close_policy(tenant text)
RETURNS int LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $cash_close_policy$
DECLARE
  rule jsonb;
BEGIN
  SELECT s.value INTO rule FROM public.tenant_settings s
    WHERE s.tenant_id = tenant AND s.category = 'billing' AND s.key = 'office_cash_close'
    FOR SHARE OF s;
  IF FOUND AND rule IS DISTINCT FROM '{"scope":"membership_cash","version":1}'::jsonb THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Membership cash close policy is unavailable';
  END IF;
  RETURN 1;
END;
$cash_close_policy$;
--> statement-breakpoint
CREATE FUNCTION public.wp08_cash_close_snapshot(
  tenant text, entity text, office text, office_day date, cutoff timestamptz
) RETURNS TABLE (payment_id uuid, collector_id text, amount bigint, state text)
LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $cash_close_snapshot$
  SELECT p.id, p.issuer_id, p.amount_mkd_minor,
    CASE WHEN s.payment_id IS NOT NULL THEN 'verified'
      WHEN h.payment_id IS NOT NULL THEN 'handed_in' ELSE 'collected' END
  FROM public.membership_payments p
  LEFT JOIN public.membership_cash_hand_ins h
    ON h.tenant_id = p.tenant_id AND h.legal_entity_id = p.legal_entity_id AND h.payment_id = p.id
    AND h.handed_in_at < cutoff
  LEFT JOIN public.membership_payment_settlements s
    ON s.tenant_id = p.tenant_id AND s.legal_entity_id = p.legal_entity_id AND s.payment_id = p.id
    AND s.verified_at < cutoff
  WHERE p.tenant_id = tenant AND p.legal_entity_id = entity AND p.office_id = office
    AND p.channel = 'cash' AND p.issued_at >= (office_day::timestamp AT TIME ZONE 'Europe/Skopje')
    AND p.issued_at < cutoff;
$cash_close_snapshot$;
--> statement-breakpoint
CREATE FUNCTION public.wp08_cash_deposit_totals(tenant text, office text, office_day date)
RETURNS TABLE (legal_entity_id text, deposited bigint, pending boolean)
LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $cash_deposit_totals$
  SELECT d.legal_entity_id,
    coalesce(sum(CASE WHEN v.deposit_id IS NULL THEN 0
      WHEN d.reverses_id IS NULL THEN d.amount_mkd_minor
      WHEN original_verification.deposit_id IS NOT NULL THEN -d.amount_mkd_minor
      ELSE 0 END), 0)::bigint,
    coalesce(bool_or(v.deposit_id IS NULL AND cancellation_checked.deposit_id IS NULL), false)
  FROM public.membership_cash_deposits d
  LEFT JOIN public.membership_cash_deposit_verifications v
    ON v.tenant_id = d.tenant_id AND v.deposit_id = d.id
  LEFT JOIN public.membership_cash_deposit_verifications original_verification
    ON original_verification.tenant_id = d.tenant_id
    AND original_verification.deposit_id = d.reverses_id
  LEFT JOIN public.membership_cash_deposits cancellation
    ON cancellation.tenant_id = d.tenant_id AND cancellation.reverses_id = d.id
  LEFT JOIN public.membership_cash_deposit_verifications cancellation_checked
    ON cancellation_checked.tenant_id = cancellation.tenant_id
    AND cancellation_checked.deposit_id = cancellation.id
  WHERE d.tenant_id = tenant AND d.office_id = office AND d.business_date = office_day
  GROUP BY d.legal_entity_id;
$cash_deposit_totals$;
--> statement-breakpoint
CREATE FUNCTION public.close_membership_office_cash(
  entity text, office text, office_day date, operation_key text
) RETURNS TABLE (id uuid, state text, collected_mkd_minor bigint, deposited_mkd_minor bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
SET row_security = on AS $cash_close$
DECLARE
  tenant text := nullif(current_setting('app.current_tenant_id', true), '');
  actor text;
  recorded timestamptz;
  cutoff timestamptz;
  version int;
  collected bigint;
  deposited bigint;
  pending boolean;
  fact_id uuid;
  prior_variance public.membership_cash_close_variances%ROWTYPE;
  prior_close public.membership_office_cash_closes%ROWTYPE;
BEGIN
  PERFORM public.wp08_cash_lock_office(tenant, office);
  actor := public.wp08_cash_finance_actor(tenant, entity, office);
  recorded := clock_timestamp();
  IF office_day IS NULL OR NOT isfinite(office_day)
    OR office_day > (recorded AT TIME ZONE 'Europe/Skopje')::date
    OR operation_key IS NULL OR length(btrim(operation_key)) NOT BETWEEN 1 AND 255 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid membership cash close';
  END IF;
  cutoff := ((office_day + 1)::timestamp AT TIME ZONE 'Europe/Skopje');

  SELECT v.* INTO prior_variance FROM public.membership_cash_close_variances v
    WHERE v.tenant_id = tenant AND v.legal_entity_id = entity AND v.office_id = office
      AND v.business_date = office_day AND v.recorded_by = actor
      AND v.operation_key = close_membership_office_cash.operation_key;
  IF FOUND THEN
    RETURN QUERY SELECT prior_variance.id, 'variance'::text, prior_variance.collected_amount_mkd_minor,
      prior_variance.deposited_amount_mkd_minor;
    RETURN;
  END IF;

  SELECT c.* INTO prior_close FROM public.membership_office_cash_closes c
    WHERE c.tenant_id = tenant AND c.legal_entity_id = entity AND c.office_id = office
      AND c.business_date = office_day;
  IF FOUND THEN
    RETURN QUERY SELECT prior_close.id, 'closed'::text, prior_close.collected_amount_mkd_minor,
      prior_close.deposited_amount_mkd_minor;
    RETURN;
  END IF;

  PERFORM public.wp08_cash_require_open_day(tenant, office, office_day);
  version := public.wp08_cash_close_policy(tenant);
  -- One result represents the whole office day. Until a multi-entity office has an
  -- approved ledger policy, refuse an office day with membership cash in another entity.
  IF EXISTS (
    SELECT FROM public.membership_payments p
    WHERE p.tenant_id = tenant AND p.office_id = office AND p.channel = 'cash'
      AND p.legal_entity_id <> entity
      AND p.issued_at >= (office_day::timestamp AT TIME ZONE 'Europe/Skopje') AND p.issued_at < cutoff
  ) OR EXISTS (
    SELECT FROM public.wp08_cash_deposit_totals(tenant, office, office_day) totals
    WHERE totals.legal_entity_id <> entity AND (totals.deposited <> 0 OR totals.pending)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Membership cash operation refused';
  END IF;
  SELECT coalesce(sum(f.amount), 0) INTO collected
    FROM public.wp08_cash_close_snapshot(tenant, entity, office, office_day, cutoff) f;
  SELECT totals.deposited, totals.pending INTO deposited, pending
    FROM public.wp08_cash_deposit_totals(tenant, office, office_day) totals
    WHERE totals.legal_entity_id = entity;
  deposited := coalesce(deposited, 0);
  pending := coalesce(pending, false);

  IF collected <> deposited THEN
    INSERT INTO public.membership_cash_close_variances AS v (
      tenant_id, legal_entity_id, office_id, business_date, recorded_by, recorded_at,
      operation_key, policy_version, collected_amount_mkd_minor, deposited_amount_mkd_minor
    ) VALUES (
      tenant, entity, office, office_day, actor, recorded, operation_key, version, collected, deposited
    ) RETURNING v.id INTO fact_id;
    PERFORM public.wp08_cash_audit(tenant, actor, office, 'membership.cash_close_variance', fact_id);
    RETURN QUERY SELECT fact_id, 'variance'::text, collected, deposited;
    RETURN;
  END IF;

  IF pending THEN
    RETURN QUERY SELECT NULL::uuid, 'pending_deposit'::text, collected, deposited;
    RETURN;
  END IF;

  INSERT INTO public.membership_office_cash_closes AS c (
    tenant_id, legal_entity_id, office_id, business_date, closed_by, closed_at, policy_version,
    opening_amount_mkd_minor, collected_amount_mkd_minor, deposited_amount_mkd_minor, ending_amount_mkd_minor
  ) VALUES (
    tenant, entity, office, office_day, actor, recorded, version, 0, collected, deposited, 0
  ) RETURNING c.id INTO fact_id;

  INSERT INTO public.membership_office_cash_close_items (
    tenant_id, legal_entity_id, office_id, business_date, payment_id, collector_id, state
  ) SELECT tenant, entity, office, office_day, f.payment_id, f.collector_id, f.state
    FROM public.wp08_cash_close_snapshot(tenant, entity, office, office_day, cutoff) f;

  PERFORM public.wp08_cash_audit(tenant, actor, office, 'membership.cash_close_completed', fact_id);
  RETURN QUERY SELECT fact_id, 'closed'::text, collected, deposited;
END;
$cash_close$;
--> statement-breakpoint
-- Staff cannot read finance close rows directly. The trigger performs the closed-day
-- check with the capability's office-limited read before any admitted insert commits.
CREATE FUNCTION public.wp08_cash_writer_cutoff()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
SET row_security = on AS $cash_writer_cutoff$
DECLARE
  office text;
  recorded timestamptz;
  invoker name := coalesce(nullif(current_setting('role', true), 'none'), session_user)::name;
BEGIN
  -- The migration owner and disposable fixture owner seed historical rows directly.
  IF EXISTS (
    SELECT FROM pg_class relation JOIN pg_roles actor_role ON actor_role.rolname = invoker
    WHERE relation.oid = TG_RELID AND (relation.relowner = actor_role.oid OR actor_role.rolsuper)
  ) THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'membership_payments' THEN
    office := NEW.office_id;
  ELSE
    SELECT p.office_id INTO office FROM public.membership_payments p
      WHERE p.tenant_id = NEW.tenant_id AND p.legal_entity_id = NEW.legal_entity_id
        AND p.id = NEW.payment_id AND p.channel = 'cash';
  END IF;
  IF office IS NULL OR NEW.tenant_id IS DISTINCT FROM nullif(current_setting('app.current_tenant_id', true), '')
    OR NEW.tenant_id IS DISTINCT FROM nullif(current_setting('app.current_access_tenant_id', true), '') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Membership cash operation refused';
  END IF;

  PERFORM public.wp08_cash_lock_office(NEW.tenant_id, office);
  recorded := clock_timestamp();
  PERFORM public.wp08_cash_require_open_day(
    NEW.tenant_id, office, (recorded AT TIME ZONE 'Europe/Skopje')::date
  );

  CASE TG_TABLE_NAME
    WHEN 'membership_payments' THEN NEW.issued_at := recorded;
    WHEN 'membership_cash_hand_ins' THEN NEW.handed_in_at := recorded;
    WHEN 'membership_payment_settlements' THEN NEW.verified_at := recorded;
    WHEN 'membership_payment_reconciliations' THEN NEW.recorded_at := recorded;
    ELSE RAISE EXCEPTION 'Unknown membership cash relation';
  END CASE;
  RETURN NEW;
END;
$cash_writer_cutoff$;
--> statement-breakpoint
CREATE TRIGGER wp08_cash_payment_cutoff BEFORE INSERT ON public.membership_payments
FOR EACH ROW WHEN (NEW.channel = 'cash')
EXECUTE FUNCTION public.wp08_cash_writer_cutoff();
--> statement-breakpoint
CREATE TRIGGER wp08_cash_hand_in_cutoff BEFORE INSERT ON public.membership_cash_hand_ins
FOR EACH ROW EXECUTE FUNCTION public.wp08_cash_writer_cutoff();
--> statement-breakpoint
CREATE TRIGGER wp08_cash_settlement_cutoff BEFORE INSERT ON public.membership_payment_settlements
FOR EACH ROW WHEN (NEW.channel = 'cash')
EXECUTE FUNCTION public.wp08_cash_writer_cutoff();
--> statement-breakpoint
CREATE TRIGGER wp08_cash_reconciliation_cutoff BEFORE INSERT ON public.membership_payment_reconciliations
FOR EACH ROW EXECUTE FUNCTION public.wp08_cash_writer_cutoff();
--> statement-breakpoint
CREATE POLICY wp08_cash_request_select ON public.membership_cash_office_requests
  FOR SELECT USING (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')
    AND tenant_id = nullif(current_setting('app.current_access_tenant_id', true), '')
    AND actor_id = nullif(current_setting('app.current_actor_id', true), '')
  );
--> statement-breakpoint
CREATE POLICY wp08_cash_request_insert ON public.membership_cash_office_requests
  FOR INSERT WITH CHECK (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')
    AND tenant_id = nullif(current_setting('app.current_access_tenant_id', true), '')
    AND actor_id = nullif(current_setting('app.current_actor_id', true), '')
    AND nullif(current_setting('app.current_actor_role', true), '') IN ('admin', 'tenant_admin')
  );
--> statement-breakpoint
CREATE POLICY wp08_cash_request_cleanup ON public.membership_cash_office_requests
  FOR DELETE TO interdomestik_wp08_cash_close USING (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')
    AND tenant_id = nullif(current_setting('app.current_access_tenant_id', true), '')
    AND actor_id = nullif(current_setting('app.current_actor_id', true), '')
  );
--> statement-breakpoint
GRANT SELECT (id, tenant_id), DELETE ON public.membership_cash_office_requests
  TO interdomestik_wp08_cash_close;
--> statement-breakpoint
CREATE FUNCTION public.wp08_cash_dispatch()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
SET row_security = on AS $cash_dispatch$
DECLARE
  request jsonb := NEW.input;
BEGIN
  IF TG_WHEN = 'AFTER' THEN
    DELETE FROM public.membership_cash_office_requests
      WHERE id = NEW.id AND tenant_id = NEW.tenant_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Membership cash receipt cleanup failed';
    END IF;
    RETURN NULL;
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM nullif(current_setting('app.current_tenant_id', true), '')
    OR NEW.tenant_id IS DISTINCT FROM nullif(current_setting('app.current_access_tenant_id', true), '')
    OR NEW.actor_id IS DISTINCT FROM nullif(current_setting('app.current_actor_id', true), '')
    OR coalesce(nullif(current_setting('app.current_actor_role', true), ''), '') NOT IN ('admin', 'tenant_admin') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Membership cash operation refused';
  END IF;
  IF jsonb_typeof(request) IS DISTINCT FROM 'object' OR pg_column_size(request) > 4096 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid membership cash input';
  END IF;

  CASE NEW.operation
    WHEN 'deposit' THEN
      NEW.result := jsonb_build_object('id', public.record_membership_cash_deposit(
        request->>'entity', request->>'office', (request->>'officeDay')::date,
        (request->>'depositedOn')::date, request->>'bank', request->>'slipNumber',
        (request->>'minor')::bigint, (request->>'reversesId')::uuid, (request->>'replacesId')::uuid
      ));
    WHEN 'verify' THEN
      NEW.result := jsonb_build_object('id', public.verify_membership_cash_deposit((request->>'id')::uuid));
    WHEN 'close' THEN
      SELECT jsonb_build_object('id', close_result.id, 'state', close_result.state,
          'collected_mkd_minor', close_result.collected_mkd_minor::text,
          'deposited_mkd_minor', close_result.deposited_mkd_minor::text)
      INTO NEW.result
      FROM public.close_membership_office_cash(
        request->>'entity', request->>'office', (request->>'officeDay')::date, request->>'operationKey'
      ) close_result;
    ELSE
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Unknown membership cash operation';
  END CASE;
  NEW.input := NULL;
  RETURN NEW;
END;
$cash_dispatch$;
--> statement-breakpoint
CREATE TRIGGER wp08_cash_dispatch_request BEFORE INSERT ON public.membership_cash_office_requests
FOR EACH ROW EXECUTE FUNCTION public.wp08_cash_dispatch();
--> statement-breakpoint
CREATE TRIGGER wp08_cash_remove_request AFTER INSERT ON public.membership_cash_office_requests
FOR EACH ROW EXECUTE FUNCTION public.wp08_cash_dispatch();
--> statement-breakpoint
DO $office_cash_functions$
DECLARE
  capability regrole := 'interdomestik_wp08_cash_close'::regrole;
  set_access boolean := pg_has_role(CURRENT_USER, capability, 'SET');
  routine regprocedure;
  role_revoke record;
  migration_owner name := CURRENT_USER;
BEGIN
  -- Refuse any existing privilege path from a runtime or provider role to the capability.
  IF EXISTS (
    SELECT FROM pg_roles r WHERE r.rolname <> CURRENT_USER
      AND (r.rolname IN ('anon', 'authenticated', 'service_role')
        OR r.rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
      AND (pg_has_role(r.oid, capability, 'SET') OR pg_has_role(r.oid, capability, 'USAGE'))
  ) THEN
    RAISE EXCEPTION 'Unexpected office cash capability role membership';
  END IF;
  IF EXISTS (
    SELECT FROM pg_auth_members m WHERE m.roleid = capability
      AND m.member <> migration_owner::regrole AND (m.inherit_option OR m.set_option)
  ) THEN
    RAISE EXCEPTION 'Unexpected office cash capability has a privileged member';
  END IF;
  IF NOT set_access THEN
    GRANT interdomestik_wp08_cash_close TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
  END IF;
  FOREACH routine IN ARRAY ARRAY[
    'public.wp08_cash_lock_office(text,text)'::regprocedure,
    'public.wp08_cash_finance_actor(text,text,text)'::regprocedure,
    'public.wp08_cash_require_open_day(text,text,date)'::regprocedure,
    'public.wp08_cash_audit(text,text,text,text,uuid)'::regprocedure,
    'public.wp08_cash_close_policy(text)'::regprocedure,
    'public.wp08_cash_close_snapshot(text,text,text,date,timestamp with time zone)'::regprocedure,
    'public.record_membership_cash_deposit(text,text,date,date,text,text,bigint,uuid,uuid)'::regprocedure,
    'public.verify_membership_cash_deposit(uuid)'::regprocedure,
    'public.close_membership_office_cash(text,text,date,text)'::regprocedure,
    'public.wp08_cash_deposit_totals(text,text,date)'::regprocedure,
    'public.wp08_cash_writer_cutoff()'::regprocedure,
    'public.wp08_cash_dispatch()'::regprocedure
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', routine);
    -- Remove provider defaults as well as PUBLIC on all helper and writer routines.
    FOR role_revoke IN
      SELECT DISTINCT r.rolname FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
      JOIN pg_roles r ON r.oid = acl.grantee
      WHERE p.oid = routine AND acl.grantee <> p.proowner
    LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', routine, role_revoke.rolname);
    END LOOP;
    EXECUTE format('ALTER FUNCTION %s OWNER TO %s', routine, capability);
  END LOOP;
  IF NOT set_access THEN
    REVOKE interdomestik_wp08_cash_close FROM CURRENT_USER GRANTED BY CURRENT_USER;
  END IF;
END;
$office_cash_functions$;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM interdomestik_wp08_cash_close;
--> statement-breakpoint
-- Extend the existing provisioner without replacing any unrelated grant or changing its
-- OID, owner, ACL, security or search-path posture. Each literal anchor must match once.
DO $payment_runtime$
DECLARE
  before_routine pg_catalog.pg_proc%ROWTYPE;
  after_routine pg_catalog.pg_proc%ROWTYPE;
  definition text;
  forced_old constant text := $forced_old$    'membership_sale_kinds',$forced_old$;
  forced_new constant text := $forced_new$    'membership_sale_kinds', 'membership_payments', 'membership_cash_hand_ins',
    'membership_payment_settlements', 'membership_payment_reconciliations',
    'membership_office_cash_closes', 'membership_office_cash_close_items',
    'membership_bank_accounts', 'membership_bank_statement_items',
    'membership_cash_deposits', 'membership_cash_deposit_verifications',
    'membership_cash_close_variances', 'membership_cash_office_requests',$forced_new$;
  grant_old constant text := $grant_old$    'GRANT INSERT ON public.membership_cards TO %I',$grant_old$;
  grant_new constant text := $grant_new$    'GRANT INSERT ON public.membership_cards TO %I',
    'GRANT SELECT ON public.membership_payments, public.membership_cash_hand_ins,
      public.membership_payment_settlements, public.membership_payment_reconciliations,
      public.membership_office_cash_closes, public.membership_office_cash_close_items TO %I',
    'GRANT UPDATE (id) ON public.membership_sales TO %I',
    'GRANT SELECT ON public.membership_bank_accounts, public.membership_bank_statement_items TO %I',
    'GRANT SELECT (result) ON public.membership_cash_office_requests TO %I',
    'GRANT INSERT (tenant_id, actor_id, operation, input) ON public.membership_cash_office_requests TO %I',
    'GRANT INSERT (tenant_id, legal_entity_id, account_ref, bank_transaction_id, booked_on,
      amount_mkd_minor, payer_name, transfer_reference, recorder_id, reverses_item_id)
      ON public.membership_bank_statement_items TO %I',
    'GRANT INSERT (id, tenant_id, legal_entity_id, sale_id, channel, amount_mkd_minor, issuer_id, document_type, document_version, document_series, document_number, office_id, fiscal_series, fiscal_number, transfer_reference, receiving_account_ref) ON public.membership_payments TO %I',
    'GRANT INSERT (tenant_id, legal_entity_id, payment_id, office_id, collector_id, receiver_id) ON public.membership_cash_hand_ins TO %I',
    'GRANT INSERT (tenant_id, legal_entity_id, payment_id, channel, amount_mkd_minor, issuer_id, verifier_id, cash_hand_in_payment_id, statement_account_ref, statement_item_ref, transfer_reference) ON public.membership_payment_settlements TO %I',
    'GRANT INSERT (tenant_id, legal_entity_id, payment_id, recorded_by, evidence_ref) ON public.membership_payment_reconciliations TO %I',$grant_new$;
BEGIN
  SELECT * INTO STRICT before_routine FROM pg_catalog.pg_proc
    WHERE oid = pg_catalog.to_regprocedure('public.interdomestik_apply_runtime_grants(name)');
  IF before_routine.proowner <> CURRENT_USER::pg_catalog.regrole
    OR before_routine.prokind <> 'f' OR before_routine.prosecdef
    OR before_routine.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
    OR EXISTS (
      SELECT FROM pg_catalog.aclexplode(COALESCE(
        before_routine.proacl, pg_catalog.acldefault('f', before_routine.proowner)
      )) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    ) OR EXISTS (
      SELECT FROM pg_catalog.pg_roles r
      WHERE (r.rolname IN ('anon', 'authenticated', 'service_role')
        OR r.rolname::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
        AND pg_catalog.has_function_privilege(r.oid, before_routine.oid, 'EXECUTE')
    ) THEN
    RAISE EXCEPTION 'Existing runtime provisioner posture rejected';
  END IF;
  definition := pg_catalog.pg_get_functiondef(before_routine.oid);
  IF length(definition) - length(replace(definition, forced_old, '')) <> length(forced_old)
    OR length(definition) - length(replace(definition, grant_old, '')) <> length(grant_old) THEN
    RAISE EXCEPTION 'Runtime provisioner payment facts preimage rejected';
  END IF;
  definition := replace(replace(definition, forced_old, forced_new), grant_old, grant_new);
  EXECUTE definition;
  SELECT * INTO STRICT after_routine FROM pg_catalog.pg_proc
    WHERE oid = pg_catalog.to_regprocedure('public.interdomestik_apply_runtime_grants(name)');
  IF ROW(after_routine.oid, after_routine.proowner, after_routine.proacl,
      after_routine.prosecdef, after_routine.proconfig)
    IS DISTINCT FROM ROW(before_routine.oid, before_routine.proowner, before_routine.proacl,
      before_routine.prosecdef, before_routine.proconfig) THEN
    RAISE EXCEPTION 'Runtime provisioner posture changed';
  END IF;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'interdomestik_runtime_rls') THEN
    PERFORM public.interdomestik_apply_runtime_grants('interdomestik_runtime_rls');
  END IF;
END;
$payment_runtime$;
