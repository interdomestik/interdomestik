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
CREATE FUNCTION public.lead_payment_attempt_sale_link_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.sale_id IS NULL THEN
      RAISE check_violation USING CONSTRAINT = 'lead_payment_attempts_sale_required';
    END IF;
  ELSIF NEW.sale_id IS DISTINCT FROM OLD.sale_id THEN
    RAISE check_violation USING CONSTRAINT = 'lead_payment_attempts_sale_immutable';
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
