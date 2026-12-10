-- R-37 / Lead20 #112.1: assigned-staff vehicle witnesses only; no medical writer.
-- Existing rows, tenant policies, composite FKs, active uniqueness and UPDATE(id)
-- lock guards remain unchanged. A materialized claim_documents row is the existing
-- document-finalization boundary; this does not create or verify a storage object.
-- The relation is also forced under row-level security: the table owner is no longer exempt.
-- Owner rule 2026-12-09: evidence fixes the exact document version reviewed. The guard
-- records a digest of that version (the frozen storage coordinates plus the recorded file
-- facts) in the existing reference_id column as 'document-sha256:<hex>'; the transition reader
-- accepts a vehicle proof only while that digest still matches the current document row.
-- A change to a covered document fact revokes the active proof for good (persisted, audited), so
-- restoring the old value never revives it. A runtime evidence write and its audit row are one
-- trigger statement. No table or column is added.
ALTER TABLE public.claim_transition_evidence FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE FUNCTION public.vehicle_transition_evidence_runtime_guard_fn() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $vehicle_guard$
DECLARE
  actor text := nullif(current_setting('app.current_actor_id', true), '');
  actor_role text := nullif(current_setting('app.current_actor_role', true), '');
  case_row public.claim%ROWTYPE;
  document_row public.claim_documents%ROWTYPE;
BEGIN
  -- The audit rows are written after the row change itself, so a skipped or conflicting row
  -- (ON CONFLICT DO NOTHING, an earlier trigger returning NULL) leaves no audit row.
  IF TG_WHEN = 'AFTER' THEN
    INSERT INTO public.audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
    VALUES (gen_random_uuid()::text, NEW.tenant_id, actor, actor_role,
      CASE TG_OP WHEN 'INSERT' THEN 'claim.vehicle_transition_evidence_recorded'
        ELSE 'claim.vehicle_transition_evidence_revoked' END,
      'claim', NEW.claim_id,
      CASE TG_OP WHEN 'INSERT' THEN jsonb_build_object('evidenceId', NEW.id, 'kind', NEW.evidence_type)
        ELSE jsonb_build_object('evidenceId', NEW.id) END);
    RETURN NULL;
  END IF;
  SELECT c.* INTO case_row FROM public.claim AS c
    WHERE c.id = NEW.claim_id AND c.tenant_id = NEW.tenant_id
      AND coalesce(c.access_tenant_id, c.tenant_id) = NEW.tenant_id
      AND pg_catalog.lower(pg_catalog.btrim(
        c.category, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'
      ) COLLATE pg_catalog."C") IN ('vehicle', 'vehicle_damage', 'car_damage')
    FOR NO KEY UPDATE OF c;
  IF NOT FOUND OR actor IS NULL OR actor_role IS NULL
    OR coalesce(NEW.access_tenant_id, NEW.tenant_id) IS DISTINCT FROM NEW.tenant_id
    OR NEW.tenant_id IS DISTINCT FROM nullif(current_setting('app.current_tenant_id', true), '')
    OR NEW.tenant_id IS DISTINCT FROM nullif(current_setting('app.current_access_tenant_id', true), '')
    OR NOT EXISTS (
      SELECT FROM public."user" AS u
      WHERE u.id = actor AND u.tenant_id = NEW.tenant_id AND u.role = actor_role
    ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Vehicle transition evidence scope refused';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF actor_role IS DISTINCT FROM 'staff'
      OR NEW.recorded_by_id IS DISTINCT FROM actor
      OR NEW.recorded_by_id IS DISTINCT FROM case_row."staffId"
      OR ((NEW.evidence_type = 'vehicle_valuation_delta' AND NEW.evidence_status = 'reviewed')
        OR (NEW.evidence_type = 'service_consent' AND NEW.evidence_status = 'signed')) IS NOT TRUE
      OR NEW.reference_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Vehicle transition evidence witness refused';
    END IF;
    SELECT d.* INTO document_row FROM public.claim_documents AS d
      WHERE d.id = NEW.source_document_id
        AND d.tenant_id = NEW.tenant_id AND d.claim_id = NEW.claim_id
        AND coalesce(d.access_tenant_id, d.tenant_id) = NEW.tenant_id
        AND d.file_size > 0 AND d.created_at IS NOT NULL
        AND public.claim_document_provenance_ok(d.tenant_id, d.claim_id, d.id)
      FOR SHARE OF d;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Vehicle transition evidence document refused';
    END IF;
    -- The digest is database-owned: the runtime role has no INSERT privilege on reference_id.
    -- The same canonical array is recomputed by the transition reader (transition-evidence-read.ts).
    NEW.reference_id := 'document-sha256:' || encode(sha256(convert_to(jsonb_build_array(
      document_row.id, document_row.tenant_id, document_row.claim_id, document_row.bucket,
      document_row.file_path, document_row.file_type, document_row.file_size, document_row.name,
      document_row.category::text, document_row.classification, document_row.uploaded_by,
      document_row.created_at)::text, 'UTF8')), 'hex');
  ELSE
    IF OLD.evidence_type NOT IN ('vehicle_valuation_delta', 'service_consent')
      OR OLD.evidence_status = 'revoked'
      OR NEW.evidence_status IS DISTINCT FROM 'revoked'
      OR (to_jsonb(NEW) - ARRAY['evidence_status', 'updated_at'])
        IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['evidence_status', 'updated_at'])
      OR ((actor_role = 'staff' AND actor = case_row."staffId")
        OR actor_role IN ('admin', 'tenant_admin')) IS NOT TRUE THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Vehicle transition evidence revocation refused';
    END IF;
    NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$vehicle_guard$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.vehicle_transition_evidence_runtime_guard_fn() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER office_vehicle_transition_evidence_runtime_guard
BEFORE INSERT OR UPDATE ON public.claim_transition_evidence
FOR EACH ROW WHEN (CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
EXECUTE FUNCTION public.vehicle_transition_evidence_runtime_guard_fn();
--> statement-breakpoint
CREATE TRIGGER office_vehicle_transition_evidence_runtime_audit
AFTER INSERT OR UPDATE ON public.claim_transition_evidence
FOR EACH ROW WHEN (CURRENT_USER::text ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
EXECUTE FUNCTION public.vehicle_transition_evidence_runtime_guard_fn();
--> statement-breakpoint
-- Persistent invalidation: when a fact covered by the reviewed digest changes (by any writer; the
-- runtime role holds no UPDATE privilege on these columns), the active vehicle proof that names the
-- document is revoked and audited in the same statement. Restoring the old value later leaves the
-- revoked row revoked, so a new review is needed. It runs with the owner's privileges so that any
-- writer of a document fact, whatever its grants, persists the invalidation. The relation is forced,
-- so the tenant the policies read is set for the statement only and restored (the evidence tenant is
-- the document tenant by composite FK).
CREATE FUNCTION public.vehicle_transition_document_change_fn() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $vehicle_document$
DECLARE
  previous text := current_setting('app.current_access_tenant_id', true);
BEGIN
  PERFORM set_config('app.current_access_tenant_id', OLD.tenant_id, true);
  WITH revoked AS (
    UPDATE public.claim_transition_evidence AS e
      SET evidence_status = 'revoked', updated_at = clock_timestamp()
      WHERE e.source_document_id = OLD.id
        AND e.evidence_type IN ('vehicle_valuation_delta', 'service_consent')
        AND e.evidence_status <> 'revoked'
      RETURNING e.id, e.tenant_id, e.claim_id, e.evidence_type
  )
  INSERT INTO public.audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
  SELECT gen_random_uuid()::text, r.tenant_id, NULL, 'system',
    'claim.vehicle_transition_evidence_revoked', 'claim', r.claim_id,
    jsonb_build_object('evidenceId', r.id, 'kind', r.evidence_type,
      'reason', 'source_document_changed', 'documentId', OLD.id)
  FROM revoked AS r;
  PERFORM set_config('app.current_access_tenant_id', coalesce(previous, ''), true);
  RETURN NULL;
END;
$vehicle_document$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.vehicle_transition_document_change_fn() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER office_vehicle_transition_document_change
AFTER UPDATE OF id, tenant_id, claim_id, bucket, file_path, file_type, file_size, name, category,
  classification, uploaded_by, created_at ON public.claim_documents
FOR EACH ROW WHEN (
  ROW(OLD.id, OLD.tenant_id, OLD.claim_id, OLD.bucket, OLD.file_path, OLD.file_type, OLD.file_size,
    OLD.name, OLD.category, OLD.classification, OLD.uploaded_by, OLD.created_at)
  IS DISTINCT FROM
  ROW(NEW.id, NEW.tenant_id, NEW.claim_id, NEW.bucket, NEW.file_path, NEW.file_type, NEW.file_size,
    NEW.name, NEW.category, NEW.classification, NEW.uploaded_by, NEW.created_at))
EXECUTE FUNCTION public.vehicle_transition_document_change_fn();
--> statement-breakpoint
-- Extend the existing provisioner, including late role creation, without replacing
-- any unrelated grant or changing its OID/owner/ACL/security/search-path posture.
-- Exactly one literal grant and one insertion anchor must match the reviewed source.
DO $vehicle_grants$
DECLARE
  before_routine pg_catalog.pg_proc%ROWTYPE;
  after_routine pg_catalog.pg_proc%ROWTYPE;
  definition text;
  guard_hash text;
  document_hash text;
  document_when text;
  document_columns text;
  old_grant constant text := 'GRANT SELECT, UPDATE (id) ON public.claim_transition_evidence TO %I';
  new_grant constant text := 'GRANT SELECT, INSERT (id, tenant_id, claim_id, evidence_type, evidence_status, recorded_by_id, source_document_id), UPDATE (id, evidence_status) ON public.claim_transition_evidence TO %I';
  forced_old constant text := $forced_old$    'office_agent_contact_requests',
    'sponsor_handover_cancel_attempts'$forced_old$;
  forced_new constant text := $forced_new$    'claim_transition_evidence', 'office_agent_contact_requests',
    'sponsor_handover_cancel_attempts'$forced_new$;
  anchor constant text := '  -- The lock-only UPDATE(id) privileges depend on the original 0099 and 0101 trigger bodies.';
  guard_check constant text := $guard_check$
  -- The vehicle writer is valid only while its exact invoker guard is installed.
  IF NOT EXISTS (
    SELECT FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    JOIN pg_trigger t ON t.tgfoid = p.oid
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_trigger lock_guard ON lock_guard.tgrelid = c.oid
      AND lock_guard.tgname = 'wp16_claim_transition_evidence_runtime_id_guard'
    WHERE p.oid = to_regprocedure('public.vehicle_transition_evidence_runtime_guard_fn()')
      AND p.proowner = owner_oid AND NOT p.prosecdef AND l.lanname = 'plpgsql'
      AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
      AND encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') = '@VEHICLE_GUARD_SHA256@'
      AND NOT has_function_privilege(target_role.oid, p.oid, 'EXECUTE')
      AND c.relnamespace = schema_row.oid AND c.relname = 'claim_transition_evidence'
      AND c.relrowsecurity AND c.relforcerowsecurity AND c.relowner = owner_oid
      AND t.tgname = 'office_vehicle_transition_evidence_runtime_guard'
      AND t.tgenabled = 'O' AND NOT t.tgisinternal AND t.tgtype = 23
      AND t.tgnargs = 0 AND t.tgattr::text = '' AND t.tgconstraint = 0
      AND pg_get_expr(t.tgqual, t.tgrelid) = pg_get_expr(lock_guard.tgqual, lock_guard.tgrelid)
  ) OR NOT EXISTS (
    -- The audit trigger writes the record and revoke audit rows after the row change.
    SELECT FROM pg_trigger audit_trigger JOIN pg_trigger lock_guard ON lock_guard.tgrelid = audit_trigger.tgrelid
      AND lock_guard.tgname = 'wp16_claim_transition_evidence_runtime_id_guard'
    WHERE audit_trigger.tgrelid = to_regclass('public.claim_transition_evidence')
      AND audit_trigger.tgname = 'office_vehicle_transition_evidence_runtime_audit'
      AND audit_trigger.tgfoid = to_regprocedure('public.vehicle_transition_evidence_runtime_guard_fn()')
      AND audit_trigger.tgenabled = 'O' AND NOT audit_trigger.tgisinternal AND audit_trigger.tgtype = 21
      AND audit_trigger.tgnargs = 0 AND audit_trigger.tgattr::text = '' AND audit_trigger.tgconstraint = 0
      AND pg_get_expr(audit_trigger.tgqual, audit_trigger.tgrelid) = pg_get_expr(lock_guard.tgqual, lock_guard.tgrelid)
  ) OR NOT EXISTS (
    -- Persistent invalidation must be installed before any runtime role may record a proof.
    SELECT FROM pg_trigger dt JOIN pg_proc dp ON dp.oid = dt.tgfoid
    WHERE dt.tgrelid = to_regclass('public.claim_documents')
      AND dt.tgname = 'office_vehicle_transition_document_change'
      AND dt.tgenabled = 'O' AND NOT dt.tgisinternal AND dt.tgtype = 17
      AND dp.oid = to_regprocedure('public.vehicle_transition_document_change_fn()')
      AND dp.proowner = owner_oid AND dp.prosecdef
      AND dp.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
      AND encode(sha256(convert_to(dp.prosrc, 'UTF8')), 'hex') = '@DOCUMENT_GUARD_SHA256@'
      AND NOT has_function_privilege(target_role.oid, dp.oid, 'EXECUTE')
      AND dt.tgnargs = 0 AND dt.tgconstraint = 0
      AND substring(pg_get_triggerdef(dt.oid) FROM ' WHEN (.*) EXECUTE FUNCTION ') = '@DOCUMENT_WHEN@'
      AND (SELECT string_agg(a.attname::text, ',' ORDER BY a.attnum) FROM pg_attribute a
        WHERE a.attrelid = dt.tgrelid AND a.attnum = ANY(string_to_array(dt.tgattr::text, ' ')::int2[]))
        = '@DOCUMENT_COLUMNS@'
  ) THEN
    RAISE EXCEPTION 'Vehicle transition evidence runtime guard rejected';
  END IF;

$guard_check$;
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
  IF strpos(definition, old_grant) = 0 OR split_part(definition, old_grant, 3) <> ''
    OR length(definition) - length(replace(definition, old_grant, '')) <> length(old_grant)
    OR length(definition) - length(replace(definition, anchor, '')) <> length(anchor)
    OR length(definition) - length(replace(definition, forced_old, '')) <> length(forced_old) THEN
    RAISE EXCEPTION 'Runtime provisioner vehicle grant preimage rejected';
  END IF;
  SELECT encode(sha256(convert_to(prosrc, 'UTF8')), 'hex') INTO STRICT guard_hash
    FROM pg_catalog.pg_proc
    WHERE oid = 'public.vehicle_transition_evidence_runtime_guard_fn()'::pg_catalog.regprocedure;
  SELECT encode(sha256(convert_to(prosrc, 'UTF8')), 'hex') INTO STRICT document_hash
    FROM pg_catalog.pg_proc
    WHERE oid = 'public.vehicle_transition_document_change_fn()'::pg_catalog.regprocedure;
  -- The provisioner pins which relations are forced; the evidence relation joins them.
  SELECT substring(pg_get_triggerdef(t.oid) FROM ' WHEN (.*) EXECUTE FUNCTION '),
      (SELECT string_agg(a.attname::text, ',' ORDER BY a.attnum) FROM pg_attribute a
        WHERE a.attrelid = t.tgrelid AND a.attnum = ANY(string_to_array(t.tgattr::text, ' ')::int2[]))
    INTO STRICT document_when, document_columns
    FROM pg_trigger t WHERE t.tgrelid = 'public.claim_documents'::regclass
      AND t.tgname = 'office_vehicle_transition_document_change';
  definition := replace(replace(definition, old_grant, new_grant), forced_old, forced_new);
  definition := replace(definition, anchor,
    replace(replace(replace(replace(guard_check, '@VEHICLE_GUARD_SHA256@', guard_hash),
      '@DOCUMENT_GUARD_SHA256@', document_hash),
      '@DOCUMENT_WHEN@', replace(document_when, '''', '''''')),
      '@DOCUMENT_COLUMNS@', replace(document_columns, '''', '''''')) || anchor);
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
$vehicle_grants$;
