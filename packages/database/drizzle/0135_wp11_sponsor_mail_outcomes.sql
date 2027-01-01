-- Close and drain every legacy sender and reader before running this migration.
DO $hold$
DECLARE
  outbox constant regclass := 'public.sponsor_mail_outbox';
  owner_oid constant oid := current_user::regrole;
  saved_rls constant text := current_setting('row_security');
  saved_access constant text := current_setting('app.current_access_tenant_id', true);
  cutover timestamptz;
  expected bigint;
  changed bigint;
  totals jsonb;
  expected_totals jsonb;
  held constant text := $predicate$
    state IN ('claimed','failed')
    OR (state = 'queued' AND (attempts <> 0 OR last_error_code IS NOT NULL OR lease_until IS NOT NULL OR terminal_at IS NOT NULL))
    OR (kind = 'activation' AND state = 'sent')
    OR (state = 'skipped' AND (lease_until IS NOT NULL OR attempts > 1
      OR (attempts = 1 AND kind <> 'activation' AND (
        last_error_code = 'email_suppressed' OR (last_error_code = 'aged_mail'
          AND kind NOT IN ('sponsor_notice','handover_confirmed','handover_pending'))))))
  $predicate$;
BEGIN
  LOCK TABLE public.sponsor_mail_outbox IN ACCESS EXCLUSIVE MODE;
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_class WHERE oid = outbox
    AND relowner = owner_oid AND relrowsecurity AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'WP-11 sponsor hold requires the current table owner and forced RLS';
  END IF;

  PERFORM set_config('row_security', 'on', true);
  PERFORM set_config('app.current_access_tenant_id', '', true);
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_policy WHERE polrelid = outbox
    AND polname = 'sponsor_mail_outbox_tenant_policy' AND polpermissive AND polcmd = '*'
    AND polroles = ARRAY[0::oid] AND pg_get_expr(polqual, polrelid) = pg_get_expr(polwithcheck, polrelid)
    AND regexp_replace(pg_get_expr(polqual, polrelid), '[()[:space:]]', '', 'g')
      IN ('tenant_id=SELECTcurrent_setting''app.current_access_tenant_id''::text,trueAScurrent_setting',
          'tenant_id=SELECTcurrent_setting''app.current_access_tenant_id''::text,trueAScurrent_setting::text'))
    OR EXISTS (SELECT FROM pg_catalog.pg_policy p WHERE p.polrelid = outbox
      AND (p.polname IN ('wp11_0135_sponsor_hold_select', 'wp11_0135_sponsor_hold_update')
        OR (NOT p.polpermissive AND p.polcmd IN ('*','r','w') AND row_security_active(outbox)
          AND EXISTS (SELECT FROM unnest(p.polroles) AS r(oid)
            WHERE CASE WHEN r.oid = 0 THEN true ELSE pg_has_role(r.oid, 'USAGE') END)))) THEN
    RAISE EXCEPTION 'WP-11 sponsor hold found unexpected policy posture';
  END IF;

  EXECUTE format('CREATE POLICY wp11_0135_sponsor_hold_select ON public.sponsor_mail_outbox FOR SELECT TO %I USING (true)', current_user);
  EXECUTE format('CREATE POLICY wp11_0135_sponsor_hold_update ON public.sponsor_mail_outbox FOR UPDATE TO %I USING (
    state IN (''claimed'',''failed'')
    OR (state = ''queued'' AND (attempts <> 0 OR last_error_code IS NOT NULL OR lease_until IS NOT NULL OR terminal_at IS NOT NULL))
    OR (kind = ''activation'' AND state = ''sent'')
    OR (state = ''skipped'' AND (lease_until IS NOT NULL OR attempts > 1
      OR (attempts = 1 AND kind <> ''activation'' AND (
        last_error_code = ''email_suppressed'' OR (last_error_code = ''aged_mail''
          AND kind NOT IN (''sponsor_notice'',''handover_confirmed'',''handover_pending''))))))
  ) WITH CHECK (state = ''unconfirmed'')', current_user);
  IF EXISTS (SELECT FROM public.sponsor_mail_outbox WHERE state NOT IN ('queued','claimed','sent','skipped','failed')) THEN
    RAISE EXCEPTION 'WP-11 sponsor hold found an unexpected legacy state';
  END IF;

  EXECUTE 'SELECT count(*) FROM public.sponsor_mail_outbox WHERE ' || held INTO expected;
  EXECUTE 'SELECT jsonb_object_agg(tenant_id, count) FROM (
    SELECT t.id AS tenant_id, count(o.id) FROM public.tenants t
    LEFT JOIN (SELECT id, tenant_id FROM public.sponsor_mail_outbox WHERE ' || held || ') o
      ON o.tenant_id = t.id GROUP BY t.id) counted' INTO expected_totals;
  cutover := clock_timestamp();
  ALTER TABLE public.sponsor_mail_outbox
    DROP CONSTRAINT sponsor_mail_outbox_terminal_check,
    ADD CONSTRAINT sponsor_mail_outbox_terminal_check
      CHECK ((state IN ('sent','skipped','failed','unconfirmed')) = (terminal_at IS NOT NULL)) NOT VALID,
    ADD CONSTRAINT sponsor_mail_outbox_dispatching_check
      CHECK (state <> 'dispatching' OR (lease_until IS NOT NULL AND last_error_code IS NULL)) NOT VALID;
  IF expected > 0 THEN
    EXECUTE 'UPDATE public.sponsor_mail_outbox SET state = ''unconfirmed'', lease_until = NULL,
      terminal_at = coalesce(terminal_at, $1) WHERE ' || held USING cutover;
    GET DIAGNOSTICS changed = ROW_COUNT;
    IF changed <> expected THEN RAISE EXCEPTION 'WP-11 sponsor hold count mismatch'; END IF;
  END IF;
  IF (SELECT count(*) FROM public.sponsor_mail_outbox WHERE state = 'unconfirmed') <> expected THEN
    RAISE EXCEPTION 'WP-11 sponsor hold did not reconcile';
  END IF;
  SELECT jsonb_object_agg(tenant_id, count) INTO totals FROM (
    SELECT t.id AS tenant_id, count(o.id) FROM public.tenants t
    LEFT JOIN public.sponsor_mail_outbox o ON o.tenant_id = t.id AND o.state = 'unconfirmed'
    GROUP BY t.id
  ) counted;
  IF totals IS DISTINCT FROM expected_totals THEN RAISE EXCEPTION 'WP-11 sponsor hold tenant count mismatch'; END IF;
  RAISE NOTICE 'WP-11 sponsor hold total %, by tenant %', expected, coalesce(totals, '{}'::jsonb);

  ALTER TABLE public.sponsor_mail_outbox
    VALIDATE CONSTRAINT sponsor_mail_outbox_terminal_check,
    VALIDATE CONSTRAINT sponsor_mail_outbox_dispatching_check;
  DROP POLICY wp11_0135_sponsor_hold_select ON public.sponsor_mail_outbox;
  DROP POLICY wp11_0135_sponsor_hold_update ON public.sponsor_mail_outbox;
  PERFORM set_config('app.current_access_tenant_id', coalesce(saved_access, ''), true);
  PERFORM set_config('row_security', saved_rls, true);
END;
$hold$;
