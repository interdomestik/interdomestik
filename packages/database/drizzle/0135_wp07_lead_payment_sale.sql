ALTER TABLE public.membership_sales
  ADD CONSTRAINT membership_sales_tenant_lead_id_uq UNIQUE (tenant_id, lead_id, id);
--> statement-breakpoint
ALTER TABLE public.lead_payment_attempts ADD COLUMN sale_id text;
--> statement-breakpoint
ALTER TABLE public.lead_payment_attempts
  ADD CONSTRAINT lead_payment_attempts_sale_fk FOREIGN KEY (tenant_id, lead_id, sale_id)
    REFERENCES public.membership_sales (tenant_id, lead_id, id),
  ADD CONSTRAINT lead_payment_attempts_tenant_sale_uq UNIQUE (tenant_id, sale_id);
--> statement-breakpoint
-- The privacy procedure follows every foreign key of a readable table, so it reads this one too.
GRANT SELECT (sale_id) ON public.lead_payment_attempts TO interdomestik_privacy_owner;
--> statement-breakpoint
-- The owner of the table may insert a row without a sale (seeds, rows from before the link). Such a
-- row never becomes approved: every approval locks the live sale of this lead.
CREATE FUNCTION public.lead_payment_attempt_sale_link_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.sale_id IS NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM pg_class WHERE oid = TG_RELID AND relowner = current_user::regrole::oid
      ) THEN
        RAISE check_violation USING CONSTRAINT = 'lead_payment_attempts_sale_required';
      END IF;
      RETURN NEW;
    END IF;
  ELSIF NEW.sale_id IS DISTINCT FROM OLD.sale_id THEN
    RAISE check_violation USING CONSTRAINT = 'lead_payment_attempts_sale_immutable';
  ELSIF OLD.status = 'succeeded' THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'succeeded' THEN
    -- FOR SHARE conflicts with the update that voids the sale: neither can pass the other.
    PERFORM 1 FROM public.membership_sales AS sale
      WHERE NEW.method = 'cash'
        AND sale.tenant_id = NEW.tenant_id AND sale.lead_id = NEW.lead_id AND sale.id = NEW.sale_id
        AND sale.voided_at IS NULL AND sale.kind = 'individual' AND sale.channel = 'cash'
        AND sale.amount_mkd_minor = NEW.amount AND sale.rate_quote = NEW.currency
      FOR SHARE;
    IF NOT FOUND THEN
      RAISE check_violation USING CONSTRAINT = 'lead_payment_attempts_live_sale_required';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER lead_payment_attempt_sale_link_guard
  BEFORE INSERT OR UPDATE ON public.lead_payment_attempts
  FOR EACH ROW EXECUTE FUNCTION public.lead_payment_attempt_sale_link_guard();
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.lead_payment_attempt_sale_link_guard() FROM PUBLIC;
--> statement-breakpoint
DO $inventory$
DECLARE
  previous_row_security constant text := current_setting('row_security');
  bypasses_rls constant boolean := EXISTS (
    SELECT FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  );
  changed bigint;
BEGIN
  PERFORM set_config('row_security', 'on', true);
  EXECUTE format('CREATE POLICY privacy_lead_payment_map_update ON public.privacy_map FOR UPDATE
    TO %I USING (table_name = ''lead_payment_attempts'')
    WITH CHECK (table_name = ''lead_payment_attempts'')', current_user);

  -- The first-build reader applies this exact replacement too.
  IF bypasses_rls THEN
    UPDATE public.privacy_map SET text_columns = ARRAY['id','tenant_id','lead_id','method',
      'status','currency','paddle_checkout_id','paddle_transaction_id','verified_by',
      'verification_note','sale_id']
    WHERE table_name = 'lead_payment_attempts';
  ELSE
    UPDATE public.privacy_map SET text_columns = ARRAY['id','tenant_id','lead_id','method',
      'status','currency','paddle_checkout_id','paddle_transaction_id','verified_by',
      'verification_note','sale_id'];
  END IF;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 1 THEN RAISE EXCEPTION 'Lead payment privacy inventory update rejected'; END IF;

  DROP POLICY privacy_lead_payment_map_update ON public.privacy_map;
  -- The classifier is invoker-rights. The forced-RLS table owner needs visibility
  -- for this proof, scoped to the two inventory tables and this transaction.
  IF NOT bypasses_rls THEN
    EXECUTE format('CREATE POLICY privacy_lead_payment_map_proof ON public.privacy_map
      FOR SELECT TO %I USING (true)', current_user);
    EXECUTE format('CREATE POLICY privacy_lead_payment_links_proof ON public.privacy_map_links
      FOR SELECT TO %I USING (true)', current_user);
  END IF;
  IF EXISTS (SELECT FROM public.privacy_map_gaps()) THEN
    RAISE EXCEPTION 'MAP_INCOMPLETE';
  END IF;
  IF NOT bypasses_rls THEN
    DROP POLICY privacy_lead_payment_map_proof ON public.privacy_map;
    DROP POLICY privacy_lead_payment_links_proof ON public.privacy_map_links;
  END IF;
  PERFORM set_config('row_security', previous_row_security, true);
END;
$inventory$;
