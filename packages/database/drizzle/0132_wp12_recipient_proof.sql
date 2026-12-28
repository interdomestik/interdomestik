-- The paired key is SQL managed so existing claimDocuments readers keep their schema.
CREATE UNIQUE INDEX claim_documents_tenant_id_id_uq ON public.claim_documents (tenant_id, id);
CREATE TABLE public.claim_document_upload_times (
  tenant_id text NOT NULL,
  document_id text PRIMARY KEY,
  uploaded_at timestamptz(3) NOT NULL,
  CONSTRAINT claim_document_upload_times_document_fk FOREIGN KEY (tenant_id, document_id)
    REFERENCES public.claim_documents (tenant_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
COMMENT ON COLUMN public.claim_document_upload_times.uploaded_at IS
  'Member case-document time. Retention follows the document. No row means no proven upload time.';
--> statement-breakpoint
CREATE FUNCTION public.claim_document_upload_time() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
BEGIN
  INSERT INTO public.claim_document_upload_times (tenant_id, document_id, uploaded_at)
  VALUES (NEW.tenant_id, NEW.id, date_trunc('milliseconds', clock_timestamp()));
  RETURN NULL;
END;
$$;
CREATE FUNCTION public.claim_document_upload_time_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
BEGIN
  IF TG_OP = 'INSERT' AND pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 AND NOT EXISTS (
    SELECT FROM public.claim_documents d WHERE d.tenant_id = OLD.tenant_id AND d.id = OLD.document_id
  ) THEN RETURN OLD; END IF;
  RAISE EXCEPTION USING ERRCODE = 'P1205', MESSAGE = 'Document upload time is maintained by document insertion and deletion';
END;
$$;
CREATE TRIGGER claim_document_stamp_upload AFTER INSERT ON public.claim_documents
  FOR EACH ROW EXECUTE FUNCTION public.claim_document_upload_time();
CREATE TRIGGER claim_document_upload_time_guard BEFORE INSERT OR UPDATE OR DELETE
  ON public.claim_document_upload_times FOR EACH ROW EXECUTE FUNCTION public.claim_document_upload_time_guard();
CREATE TRIGGER claim_document_upload_time_no_truncate BEFORE TRUNCATE
  ON public.claim_document_upload_times FOR EACH STATEMENT EXECUTE FUNCTION public.claim_document_upload_time_guard();
ALTER TABLE public.claim_documents ENABLE ALWAYS TRIGGER claim_document_stamp_upload;
ALTER TABLE public.claim_document_upload_times ENABLE ALWAYS TRIGGER claim_document_upload_time_guard;
ALTER TABLE public.claim_document_upload_times ENABLE ALWAYS TRIGGER claim_document_upload_time_no_truncate;
--> statement-breakpoint
-- Each text needs one visible character. The first set of the checks names the listed white space,
-- control and invisible characters. The second names the listed control and invisible ones, which no
-- reference may hold.
CREATE TABLE public.claim_correspondence_dispatch_proofs (
  tenant_id text NOT NULL,
  claim_id text NOT NULL,
  correspondence_id uuid PRIMARY KEY,
  destination text NOT NULL CHECK (length(destination) <= 500
    AND destination ~ '[^\u0001-\u0020\u007F-\u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u17B4\u17B5\u180B-\u180F\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]'),
  address_source text NOT NULL CHECK (address_source IN ('policy_or_contract', 'official_register', 'earlier_reply')),
  source_reference text NOT NULL CHECK (length(source_reference) <= 1000
    AND source_reference ~ '[^\u0001-\u0020\u007F-\u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u17B4\u17B5\u180B-\u180F\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]'
    AND source_reference !~ '[\u0001-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028-\u202E\u2060-\u206F\u2800\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]'),
  recorded_by text NOT NULL,
  recorded_at timestamptz(3) NOT NULL DEFAULT now(),
  active_delivered_id uuid,
  active_acknowledged_id uuid,
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  CONSTRAINT claim_dispatch_proofs_entry_fk FOREIGN KEY (tenant_id, claim_id, correspondence_id)
    REFERENCES public.claim_correspondence (tenant_id, claim_id, id) DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX claim_dispatch_proofs_case_id_uq
  ON public.claim_correspondence_dispatch_proofs (tenant_id, claim_id, correspondence_id);
CREATE TABLE public.claim_correspondence_dispatch_files (
  tenant_id text NOT NULL,
  claim_id text NOT NULL,
  correspondence_id uuid NOT NULL,
  document_id text NOT NULL,
  uploaded_at timestamptz(3) NOT NULL,
  CONSTRAINT claim_dispatch_files_proof_fk FOREIGN KEY (tenant_id, claim_id, correspondence_id)
    REFERENCES public.claim_correspondence_dispatch_proofs (tenant_id, claim_id, correspondence_id)
);
CREATE UNIQUE INDEX claim_dispatch_files_entry_document_uq
  ON public.claim_correspondence_dispatch_files (correspondence_id, document_id);
CREATE TABLE public.claim_correspondence_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  claim_id text NOT NULL,
  correspondence_id uuid NOT NULL,
  correlation_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('delivered', 'acknowledged', 'correction')),
  event_at timestamptz(3) NOT NULL,
  evidence_document_id text,
  receipt_reference text,
  attestation text,
  corrects_id uuid,
  correction_reason text,
  recorded_by text NOT NULL,
  recorded_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT claim_observations_shape CHECK (
    (kind = 'correction' AND corrects_id IS NOT NULL
      AND correction_reason IS NOT NULL AND length(correction_reason) <= 2000
      AND correction_reason ~ '[^\u0001-\u0020\u007F-\u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u17B4\u17B5\u180B-\u180F\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]'
      AND evidence_document_id IS NULL AND receipt_reference IS NULL AND attestation IS NULL)
    OR
    (kind IN ('delivered', 'acknowledged') AND corrects_id IS NULL AND correction_reason IS NULL
      AND (evidence_document_id IS NULL) <> (receipt_reference IS NULL)
      AND (receipt_reference IS NULL OR (length(receipt_reference) <= 200
        AND receipt_reference ~ '[^\u0001-\u0020\u007F-\u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u17B4\u17B5\u180B-\u180F\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]'
        AND receipt_reference !~ '[\u0001-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028-\u202E\u2060-\u206F\u2800\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]'))
      AND attestation IS NOT NULL AND length(attestation) <= 4000
      AND attestation ~ '[^\u0001-\u0020\u007F-\u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u17B4\u17B5\u180B-\u180F\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]')
  ),
  CONSTRAINT claim_observations_proof_fk FOREIGN KEY (tenant_id, claim_id, correspondence_id)
    REFERENCES public.claim_correspondence_dispatch_proofs (tenant_id, claim_id, correspondence_id)
);
CREATE INDEX claim_observations_history_idx
  ON public.claim_correspondence_observations (correspondence_id, recorded_at, id);
CREATE UNIQUE INDEX claim_observations_correlation_uq
  ON public.claim_correspondence_observations (tenant_id, correlation_id);
CREATE UNIQUE INDEX claim_observations_correction_uq
  ON public.claim_correspondence_observations (corrects_id);
--> statement-breakpoint
-- A stated reference is refused when, after compatibility decomposition (NFKD), its ASCII letters and digits,
-- ignoring case and every other character, equal those of an office receipt number of the same case, or when
-- it contains that number as whole letter/digit groups and the number has at least 6 letters and digits.
-- Look-alike letters of other scripts, changed, added or removed letters or digits, a label joined without a
-- separator, office numbers of other cases and invented references are not claimed: the signed attestation
-- carries those. The key is the reference as groups of ASCII letters and digits, one space between.
CREATE FUNCTION public.claim_recipient_reference_key(p_reference text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  SELECT ' ' || btrim(regexp_replace(lower(normalize(p_reference, NFKD) COLLATE "C"), '[^a-z0-9]+', ' ', 'g'), ' ') || ' '
$$;
CREATE FUNCTION public.claim_recipient_proof_visible(p_tenant text, p_claim text) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT FROM public.claim c WHERE c.tenant_id = p_tenant AND c.id = p_claim
      AND coalesce(c.access_tenant_id, c.tenant_id) = p_tenant AND c.case_lifecycle_state <> 'draft'
      AND c."staffId" = current_setting('app.current_actor_id', true)
      AND public.claim_inbound_staff_branch_allowed(c.tenant_id, c.branch_id)
  )
$$;
CREATE FUNCTION public.claim_recipient_proof_lock(p_tenant text, p_claim text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  case_branch text;
BEGIN
  -- Every trigger that decides on other rows calls this before its first read. Under read committed
  -- each later statement sees what the previous holder of the case lock committed.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION USING ERRCODE = 'P1207', MESSAGE = 'Recipient proof requires read committed';
  END IF;
  SELECT c.branch_id INTO case_branch FROM public.claim c
    WHERE c.tenant_id = p_tenant AND c.id = p_claim AND coalesce(c.access_tenant_id, c.tenant_id) = p_tenant
      AND c.case_lifecycle_state <> 'draft' AND c."staffId" = current_setting('app.current_actor_id', true)
      AND p_tenant = current_setting('app.current_tenant_id', true)
      AND p_tenant = current_setting('app.current_access_tenant_id', true)
    FOR UPDATE;
  IF NOT FOUND OR current_setting('app.current_actor_role', true) IS DISTINCT FROM 'staff'
    OR (nullif(current_setting('app.current_actor_branch_id', true), '') IS NOT NULL
      AND current_setting('app.current_actor_branch_id', true) IS DISTINCT FROM case_branch) THEN
    RAISE EXCEPTION USING ERRCODE = 'P1206', MESSAGE = 'Assigned staff required for recipient proof';
  END IF;
  PERFORM u.id FROM public."user" u
    WHERE u.tenant_id = p_tenant AND u.id = current_setting('app.current_actor_id', true)
      AND u.role = 'staff' AND (u.branch_id IS NULL OR u.branch_id IS NOT DISTINCT FROM case_branch)
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P1206', MESSAGE = 'Assigned staff required for recipient proof';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.claim_dispatch_proof_reserve() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
BEGIN
  PERFORM public.claim_recipient_proof_lock(NEW.tenant_id, NEW.claim_id);
  IF EXISTS (SELECT FROM public.claim_correspondence c WHERE c.id = NEW.correspondence_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P1205', MESSAGE = 'Recipient proof requires a new outbound row';
  END IF;
  NEW.recorded_by := current_setting('app.current_actor_id', true);
  NEW.recorded_at := date_trunc('milliseconds', clock_timestamp());
  NEW.version := 0;
  NEW.active_delivered_id := NULL;
  NEW.active_acknowledged_id := NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER claim_dispatch_proof_reserve BEFORE INSERT ON public.claim_correspondence_dispatch_proofs
  FOR EACH ROW EXECUTE FUNCTION public.claim_dispatch_proof_reserve();
--> statement-breakpoint
CREATE FUNCTION public.claim_dispatch_proof_complete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
DECLARE
  entry public.claim_correspondence%ROWTYPE;
  file record;
  basis record;
  frozen_count integer := 0;
  authority_count integer := 0;
  final_at timestamptz;
BEGIN
  PERFORM public.claim_recipient_proof_lock(NEW.tenant_id, NEW.claim_id);
  SELECT c.* INTO entry FROM public.claim_correspondence c
    WHERE (c.tenant_id, c.claim_id, c.id) = (NEW.tenant_id, NEW.claim_id, NEW.correspondence_id)
      AND c.direction = 'outbound' AND c.recorded_by_staff_id = NEW.recorded_by
      AND NEW.recorded_by = current_setting('app.current_actor_id', true)
      AND c.xmin = pg_current_xact_id()::xid
      AND c.created_at = transaction_timestamp()::timestamptz(3);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P1205', MESSAGE = 'Recipient proof requires a new outbound row';
  END IF;
  IF entry.occurred_at > date_trunc('milliseconds', clock_timestamp()) THEN
    RAISE EXCEPTION USING ERRCODE = 'P1204', MESSAGE = 'Dispatch event is in the future';
  END IF;
  FOR file IN
    SELECT d.id, u.uploaded_at
    FROM public.claim_correspondence_documents l
    JOIN public.claim_documents d ON (d.tenant_id, d.claim_id, d.id) = (l.tenant_id, l.claim_id, l.claim_document_id)
    LEFT JOIN public.claim_document_upload_times u ON (u.tenant_id, u.document_id) = (d.tenant_id, d.id)
    WHERE (l.tenant_id, l.claim_id, l.correspondence_id) = (NEW.tenant_id, NEW.claim_id, NEW.correspondence_id)
    ORDER BY d.id FOR SHARE OF d
  LOOP
    IF file.uploaded_at IS NULL OR file.uploaded_at > entry.occurred_at THEN
      RAISE EXCEPTION USING ERRCODE = 'P1203', MESSAGE = 'Manifest requires upload at or before dispatch';
    END IF;
    INSERT INTO public.claim_correspondence_dispatch_files
      (tenant_id, claim_id, correspondence_id, document_id, uploaded_at)
      VALUES (NEW.tenant_id, NEW.claim_id, NEW.correspondence_id, file.id, file.uploaded_at);
    frozen_count := frozen_count + 1;
  END LOOP;
  IF frozen_count <> entry.shared_document_count THEN
    RAISE EXCEPTION USING ERRCODE = 'P1205', MESSAGE = 'Proof manifest must match the entire outbound set';
  END IF;

  -- Obtain all authority locks before taking the final clock. The register takes these
  -- in the same order, and the case lock is shared with revocation and reassignment.
  PERFORM a.id FROM public.claim_authorities a
    WHERE (a.tenant_id, a.claim_id) = (NEW.tenant_id, NEW.claim_id)
      AND a.id IN (entry.recovery_authority_id, entry.representation_authority_id, entry.sharing_authority_id)
    ORDER BY a.id FOR SHARE;
  final_at := clock_timestamp();
  FOR basis IN SELECT a.* FROM public.claim_authorities a
    WHERE (a.tenant_id, a.claim_id) = (NEW.tenant_id, NEW.claim_id)
      AND a.id IN (entry.recovery_authority_id, entry.representation_authority_id, entry.sharing_authority_id)
  LOOP
    IF basis.revoked_at IS NOT NULL OR basis.granted_at > final_at OR basis.expires_at <= final_at
      OR NOT (CASE basis.id
        WHEN entry.recovery_authority_id THEN basis.kind = 'recovery_agreement' AND basis.scope = 'recovery'
        WHEN entry.representation_authority_id THEN basis.kind = 'power_of_attorney' AND basis.scope = 'representation'
          AND coalesce(public.claim_basis_jurisdiction_appropriate(NEW.tenant_id, NEW.claim_id, basis.id), false)
        WHEN entry.sharing_authority_id THEN basis.kind = 'consent_or_lawful_basis'
          AND basis.scope = 'document_sharing' AND coalesce(basis.purpose ~ '\S', false)
        ELSE false END) THEN
      RAISE EXCEPTION USING ERRCODE = 'P1202', MESSAGE = 'Outbound authority ended before proof completion';
    END IF;
    authority_count := authority_count + 1;
  END LOOP;
  IF authority_count <> 2 + (entry.sharing_authority_id IS NOT NULL)::integer THEN
    RAISE EXCEPTION USING ERRCODE = 'P1202', MESSAGE = 'Outbound authority is incomplete';
  END IF;
  PERFORM public.claim_recipient_proof_lock(NEW.tenant_id, NEW.claim_id);
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER claim_dispatch_proof_complete AFTER INSERT ON public.claim_correspondence_dispatch_proofs
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.claim_dispatch_proof_complete();
--> statement-breakpoint
CREATE FUNCTION public.claim_recipient_observation_prepare() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
DECLARE
  proof public.claim_correspondence_dispatch_proofs%ROWTYPE;
  prior public.claim_correspondence_observations%ROWTYPE;
  dispatch_at timestamptz;
  held_until timestamptz;
  final_at timestamptz;
BEGIN
  PERFORM public.claim_recipient_proof_lock(NEW.tenant_id, NEW.claim_id);
  NEW.id := gen_random_uuid();
  NEW.recorded_by := current_setting('app.current_actor_id', true);
  SELECT * INTO proof FROM public.claim_correspondence_dispatch_proofs p
    WHERE (p.tenant_id, p.claim_id, p.correspondence_id) = (NEW.tenant_id, NEW.claim_id, NEW.correspondence_id)
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P1206', MESSAGE = 'Assigned staff access to a dispatch proof is required';
  END IF;
  -- Access is settled. A repeated request keeps its first answer before any evidence is judged.
  SELECT * INTO prior FROM public.claim_correspondence_observations o
    WHERE (o.tenant_id, o.correlation_id) = (NEW.tenant_id, NEW.correlation_id);
  IF FOUND THEN
    IF ROW(prior.claim_id, prior.correspondence_id, prior.kind, prior.event_at, prior.evidence_document_id,
        prior.receipt_reference, prior.attestation, prior.corrects_id, prior.correction_reason, prior.recorded_by)
      IS NOT DISTINCT FROM
       ROW(NEW.claim_id, NEW.correspondence_id, NEW.kind, NEW.event_at, NEW.evidence_document_id,
        NEW.receipt_reference, NEW.attestation, NEW.corrects_id, NEW.correction_reason, NEW.recorded_by) THEN
      RETURN NULL;
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'P1205', MESSAGE = 'Recipient observation replay differs';
  END IF;

  SELECT c.occurred_at INTO STRICT dispatch_at FROM public.claim_correspondence c
    WHERE (c.tenant_id, c.claim_id, c.id) = (NEW.tenant_id, NEW.claim_id, NEW.correspondence_id);
  -- The evidence checks below refuse on a decision they find. An owner bound by the row rules would miss
  -- the unpublished decision of an earlier assignee, so it may not judge evidence at all.
  IF NEW.kind <> 'correction' AND row_security_active('public.claim_inbound_upload_decisions'::regclass) THEN
    RAISE EXCEPTION USING ERRCODE = 'P1208', MESSAGE = 'Recipient evidence requires an owner that sees every decision';
  END IF;
  IF NEW.evidence_document_id IS NOT NULL THEN
    PERFORM p.claim_id FROM public.claim_inbound_pilot_cases p
      WHERE (p.tenant_id, p.claim_id) = (NEW.tenant_id, NEW.claim_id)
        AND p.enrolled_at IS NOT NULL AND NOT p.paused FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P1203', MESSAGE = 'Received evidence is unavailable';
    END IF;
    -- Only times the database wrote put the file after the dispatch. The link time is rounded and the
    -- proof time is cut to milliseconds, so the order is proven only beyond that millisecond.
    held_until := proof.recorded_at + interval '1 millisecond';
    PERFORM d.id FROM public.claim_correspondence_received_documents r
      JOIN public.claim_correspondence c ON (c.tenant_id, c.claim_id, c.id) = (r.tenant_id, r.claim_id, r.correspondence_id)
      JOIN public.claim_documents d ON (d.tenant_id, d.claim_id, d.id) = (r.tenant_id, r.claim_id, r.claim_document_id)
      JOIN public.claim_inbound_upload_decisions own ON
        (own.tenant_id, own.claim_id, own.document_id) = (d.tenant_id, d.claim_id, d.id)
      WHERE (r.tenant_id, r.claim_id, r.claim_document_id) = (NEW.tenant_id, NEW.claim_id, NEW.evidence_document_id)
        AND r.created_at > held_until AND c.direction = 'inbound'
        -- Stated times can only refuse. They never stand in for the database times.
        AND c.occurred_at BETWEEN dispatch_at AND NEW.event_at
        AND NOT EXISTS (
          -- The same bytes under any document id: held, linked or stated as received before the dispatch.
          SELECT FROM public.claim_inbound_upload_decisions same
          LEFT JOIN public.claim_correspondence_received_documents older ON
            (older.tenant_id, older.claim_id, older.claim_document_id) = (same.tenant_id, same.claim_id, same.document_id)
          LEFT JOIN public.claim_correspondence receipt ON
            (receipt.tenant_id, receipt.claim_id, receipt.id) = (older.tenant_id, older.claim_id, older.correspondence_id)
          WHERE (same.tenant_id, same.claim_id, same.sha256) = (own.tenant_id, own.claim_id, own.sha256)
            AND (same.decided_at <= held_until OR older.created_at <= held_until OR receipt.occurred_at < dispatch_at)
        )
      LIMIT 1 FOR SHARE OF d;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P1203', MESSAGE = 'Evidence must be a received case file registered after dispatch';
    END IF;
  ELSIF NEW.receipt_reference IS NOT NULL AND EXISTS (
    SELECT FROM public.claim_inbound_upload_decisions d
    CROSS JOIN LATERAL (SELECT public.claim_recipient_reference_key(d.office_receipt_ref) AS office,
      public.claim_recipient_reference_key(NEW.receipt_reference) AS stated) k
    WHERE (d.tenant_id, d.claim_id) = (NEW.tenant_id, NEW.claim_id)
      AND (replace(k.office, ' ', '') = replace(k.stated, ' ', '')
        OR (length(replace(k.office, ' ', '')) >= 6 AND position(k.office IN k.stated) > 0))
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P1204', MESSAGE = 'Office receipt does not prove the recipient event';
  END IF;

  final_at := clock_timestamp();
  IF NEW.event_at < dispatch_at OR NEW.event_at > date_trunc('milliseconds', final_at) THEN
    RAISE EXCEPTION USING ERRCODE = 'P1204', MESSAGE = 'Observation event is outside dispatch chronology';
  END IF;
  NEW.recorded_at := date_trunc('milliseconds', final_at);
  RETURN NEW;
END;
$$;
CREATE FUNCTION public.claim_recipient_observation_audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
DECLARE
  proof public.claim_correspondence_dispatch_proofs%ROWTYPE;
  prior public.claim_correspondence_observations%ROWTYPE;
  opposite_at timestamptz;
BEGIN
  PERFORM public.claim_recipient_proof_lock(NEW.tenant_id, NEW.claim_id);
  SELECT * INTO STRICT proof FROM public.claim_correspondence_dispatch_proofs p
    WHERE (p.tenant_id, p.claim_id, p.correspondence_id) = (NEW.tenant_id, NEW.claim_id, NEW.correspondence_id)
    FOR UPDATE;
  IF NEW.kind = 'correction' THEN
    SELECT o.* INTO prior FROM public.claim_correspondence_observations o WHERE o.id = NEW.corrects_id
      AND (o.tenant_id, o.claim_id, o.correspondence_id) = (NEW.tenant_id, NEW.claim_id, NEW.correspondence_id);
    IF NOT FOUND OR NOT coalesce(
      (prior.kind = 'delivered' AND prior.id = proof.active_delivered_id)
      OR (prior.kind = 'acknowledged' AND prior.id = proof.active_acknowledged_id), false
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P1205', MESSAGE = 'Correction requires an active observation from this dispatch';
    END IF;
    IF NEW.event_at < prior.event_at THEN
      RAISE EXCEPTION USING ERRCODE = 'P1204', MESSAGE = 'Correction precedes the observation';
    END IF;
  ELSIF NEW.kind = 'delivered' THEN
    IF proof.active_delivered_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P1205', MESSAGE = 'Delivery already active';
    END IF;
    SELECT event_at INTO opposite_at FROM public.claim_correspondence_observations WHERE id = proof.active_acknowledged_id;
    IF NEW.event_at > opposite_at THEN
      RAISE EXCEPTION USING ERRCODE = 'P1204', MESSAGE = 'Delivery follows acknowledgment';
    END IF;
  ELSIF NEW.kind = 'acknowledged' THEN
    IF proof.active_acknowledged_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P1205', MESSAGE = 'Acknowledgment already active';
    END IF;
    SELECT event_at INTO opposite_at FROM public.claim_correspondence_observations WHERE id = proof.active_delivered_id;
    IF NEW.event_at < opposite_at THEN
      RAISE EXCEPTION USING ERRCODE = 'P1204', MESSAGE = 'Acknowledgment precedes delivery';
    END IF;
  END IF;
  UPDATE public.claim_correspondence_dispatch_proofs p SET
    active_delivered_id = CASE WHEN NEW.kind = 'delivered' THEN NEW.id
      WHEN NEW.corrects_id = p.active_delivered_id THEN NULL ELSE p.active_delivered_id END,
    active_acknowledged_id = CASE WHEN NEW.kind = 'acknowledged' THEN NEW.id
      WHEN NEW.corrects_id = p.active_acknowledged_id THEN NULL ELSE p.active_acknowledged_id END,
    version = p.version + 1
    WHERE p.correspondence_id = NEW.correspondence_id AND p.tenant_id = NEW.tenant_id
      AND p.claim_id = NEW.claim_id AND p.version = proof.version;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P1205', MESSAGE = 'Recipient proof version changed';
  END IF;
  INSERT INTO public.audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
    VALUES (gen_random_uuid()::text, NEW.tenant_id, NEW.recorded_by, 'staff',
      'claim_correspondence.observation_recorded', 'claim_correspondence_observation', NEW.id::text,
      jsonb_build_object('claimId', NEW.claim_id, 'kind', NEW.kind));
  PERFORM public.claim_recipient_proof_lock(NEW.tenant_id, NEW.claim_id);
  IF NEW.event_at > date_trunc('milliseconds', clock_timestamp()) THEN
    RAISE EXCEPTION USING ERRCODE = 'P1204', MESSAGE = 'Observation event is in the future';
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER claim_recipient_observation_prepare BEFORE INSERT ON public.claim_correspondence_observations
  FOR EACH ROW EXECUTE FUNCTION public.claim_recipient_observation_prepare();
CREATE TRIGGER claim_recipient_observation_audit AFTER INSERT ON public.claim_correspondence_observations
  FOR EACH ROW EXECUTE FUNCTION public.claim_recipient_observation_audit();
--> statement-breakpoint
CREATE FUNCTION public.claim_recipient_proof_immutable() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' AND TG_TABLE_NAME = 'claim_correspondence_dispatch_files' AND pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'claim_correspondence_dispatch_proofs' THEN
    IF pg_trigger_depth() = 2
      AND to_jsonb(NEW) - ARRAY['active_delivered_id', 'active_acknowledged_id', 'version']
        = to_jsonb(OLD) - ARRAY['active_delivered_id', 'active_acknowledged_id', 'version']
      AND NEW.version = OLD.version + 1 THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION USING ERRCODE = 'P1205', MESSAGE = 'Recipient proof history is immutable';
END;
$$;
CREATE TRIGGER claim_dispatch_proofs_immutable BEFORE UPDATE OR DELETE ON public.claim_correspondence_dispatch_proofs
  FOR EACH ROW EXECUTE FUNCTION public.claim_recipient_proof_immutable();
CREATE TRIGGER claim_dispatch_files_copy BEFORE INSERT ON public.claim_correspondence_dispatch_files
  FOR EACH ROW EXECUTE FUNCTION public.claim_recipient_proof_immutable();
CREATE TRIGGER claim_dispatch_files_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.claim_correspondence_dispatch_files
  FOR EACH STATEMENT EXECUTE FUNCTION public.claim_recipient_proof_immutable();
CREATE TRIGGER claim_observations_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.claim_correspondence_observations
  FOR EACH STATEMENT EXECUTE FUNCTION public.claim_recipient_proof_immutable();
CREATE TRIGGER claim_dispatch_proofs_no_truncate BEFORE TRUNCATE ON public.claim_correspondence_dispatch_proofs
  FOR EACH STATEMENT EXECUTE FUNCTION public.claim_recipient_proof_immutable();
--> statement-breakpoint
CREATE POLICY claim_dispatch_proofs_staff ON public.claim_correspondence_dispatch_proofs
  AS RESTRICTIVE FOR SELECT TO PUBLIC USING (public.claim_recipient_proof_visible(tenant_id, claim_id));
CREATE POLICY claim_dispatch_files_staff ON public.claim_correspondence_dispatch_files
  AS RESTRICTIVE FOR SELECT TO PUBLIC USING (public.claim_recipient_proof_visible(tenant_id, claim_id));
CREATE POLICY claim_observations_staff ON public.claim_correspondence_observations
  AS RESTRICTIVE FOR SELECT TO PUBLIC USING (public.claim_recipient_proof_visible(tenant_id, claim_id));
CREATE POLICY claim_dispatch_proofs_read ON public.claim_correspondence_dispatch_proofs FOR SELECT USING (true);
CREATE POLICY claim_dispatch_files_read ON public.claim_correspondence_dispatch_files FOR SELECT USING (true);
CREATE POLICY claim_observations_read ON public.claim_correspondence_observations FOR SELECT USING (true);
CREATE POLICY claim_dispatch_proofs_submit ON public.claim_correspondence_dispatch_proofs
  FOR INSERT WITH CHECK (public.claim_recipient_proof_visible(tenant_id, claim_id));
CREATE POLICY claim_observations_submit ON public.claim_correspondence_observations
  FOR INSERT WITH CHECK (public.claim_recipient_proof_visible(tenant_id, claim_id));
--> statement-breakpoint
DO $access$
DECLARE
  relation text;
  object_acl record;
BEGIN
  FOREACH relation IN ARRAY ARRAY['claim_document_upload_times', 'claim_correspondence_dispatch_proofs',
    'claim_correspondence_dispatch_files', 'claim_correspondence_observations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format('CREATE POLICY claim_recipient_proof_owner ON public.%I TO %I USING (true) WITH CHECK (true)',
      relation, current_user);
  END LOOP;
  FOR object_acl IN
    SELECT 'TABLE' AS kind, c.oid::regclass::text AS object, a.grantee
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
    WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('claim_document_upload_times',
      'claim_correspondence_dispatch_proofs', 'claim_correspondence_dispatch_files', 'claim_correspondence_observations')
      AND a.grantee <> c.relowner
    UNION
    SELECT 'FUNCTION', p.oid::regprocedure::text, a.grantee
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN (
      'claim_document_upload_time', 'claim_document_upload_time_guard', 'claim_recipient_proof_visible',
      'claim_recipient_proof_lock', 'claim_recipient_reference_key', 'claim_dispatch_proof_reserve', 'claim_dispatch_proof_complete',
      'claim_recipient_observation_prepare', 'claim_recipient_observation_audit', 'claim_recipient_proof_immutable')
      AND a.grantee <> p.proowner
  LOOP
    EXECUTE format('REVOKE ALL ON %s %s FROM %s', object_acl.kind, object_acl.object,
      CASE object_acl.grantee WHEN 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(object_acl.grantee)) END);
  END LOOP;
END;
$access$;
--> statement-breakpoint
DO $runtime$
DECLARE
  provisioner constant regprocedure := 'public.interdomestik_apply_runtime_grants(name)';
  forced_anchor constant text := $a$    'claim_authorities', 'claim_case_fields', 'claim_correspondence',$a$;
  grant_anchor constant text := $a$    'GRANT SELECT, INSERT ON public.audit_log TO %I',$a$;
  routine_anchor constant text := $a$    'public.claim_inbound_staff_branch_allowed(text, text)',$a$;
  new_forced constant text := $a$
    'claim_correspondence_dispatch_proofs', 'claim_correspondence_dispatch_files',
    'claim_correspondence_observations',$a$;
  new_grants constant text := $a$
    'GRANT SELECT ON public.claim_correspondence_dispatch_proofs, public.claim_correspondence_dispatch_files,
      public.claim_correspondence_observations TO %I',
    'GRANT INSERT (tenant_id, claim_id, correspondence_id, destination, address_source, source_reference,
      recorded_by, recorded_at, active_delivered_id, active_acknowledged_id, version)
      ON public.claim_correspondence_dispatch_proofs TO %I',
    'GRANT INSERT (id, tenant_id, claim_id, correspondence_id, correlation_id, kind, event_at, evidence_document_id,
      receipt_reference, attestation, corrects_id, correction_reason, recorded_by, recorded_at)
      ON public.claim_correspondence_observations TO %I',$a$;
  new_routines constant text := $a$
    'public.claim_recipient_proof_visible(text, text)',
    'public.claim_recipient_proof_lock(text, text)',$a$;
  before_routine pg_proc%ROWTYPE;
  after_routine pg_proc%ROWTYPE;
  definition text;
  grant_offset integer;
  declarations text;
  anchor text;
BEGIN
  SELECT * INTO STRICT before_routine FROM pg_proc WHERE oid = provisioner;
  IF before_routine.proowner <> current_user::regrole OR before_routine.prosecdef
    OR before_routine.prokind <> 'f'
    OR before_routine.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
    OR EXISTS (
      SELECT FROM aclexplode(coalesce(before_routine.proacl, acldefault('f', before_routine.proowner))) a
      WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    ) OR EXISTS (
      SELECT FROM pg_roles r WHERE (r.rolname IN ('anon', 'authenticated', 'service_role')
        OR r.rolname ~ '^interdomestik_(runtime_rls|e2e_runtime(_[a-z0-9]{1,24})?)$')
        AND has_function_privilege(r.oid, provisioner, 'EXECUTE')
    ) THEN
    RAISE EXCEPTION 'Existing runtime provisioner posture rejected';
  END IF;
  definition := pg_get_functiondef(provisioner);
  IF length(definition) - length(replace(definition, grant_anchor, '')) <> length(grant_anchor) THEN
    RAISE EXCEPTION 'Recipient proof runtime provisioner preimage rejected';
  END IF;
  -- WP-18 repeats the declarations in its audience validator after the grant block.
  grant_offset := strpos(definition, grant_anchor);
  declarations := left(definition, grant_offset - 1);
  FOREACH anchor IN ARRAY ARRAY[forced_anchor, routine_anchor] LOOP
    IF length(declarations) - length(replace(declarations, anchor, '')) <> length(anchor) THEN
      RAISE EXCEPTION 'Recipient proof runtime provisioner preimage rejected';
    END IF;
  END LOOP;
  definition := replace(replace(declarations, forced_anchor, forced_anchor || new_forced),
    routine_anchor, routine_anchor || new_routines) || grant_anchor || new_grants
    || substring(definition FROM grant_offset + length(grant_anchor));
  EXECUTE definition;
  SELECT * INTO STRICT after_routine FROM pg_proc WHERE oid = provisioner;
  IF ROW(after_routine.oid, after_routine.proowner, after_routine.proacl,
      after_routine.prosecdef, after_routine.proconfig)
    IS DISTINCT FROM ROW(before_routine.oid, before_routine.proowner, before_routine.proacl,
      before_routine.prosecdef, before_routine.proconfig) THEN
    RAISE EXCEPTION 'Runtime provisioner posture changed';
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'interdomestik_runtime_rls') THEN
    PERFORM public.interdomestik_apply_runtime_grants('interdomestik_runtime_rls');
  END IF;
END;
$runtime$;
--> statement-breakpoint
-- Add only inventory metadata. Leave the four privacy roles without product grants.
DO $policy$ BEGIN
  EXECUTE format('CREATE POLICY privacy_recipient_map_install ON public.privacy_map FOR INSERT TO %I WITH CHECK (true)', current_user);
END; $policy$;
--> statement-breakpoint
-- Inventory all text-like columns, including staff IDs and bounded codes. Upload times are timestamps.
INSERT INTO public.privacy_map (table_name, holds, action, readable, no_key, step, key_columns, entity_names, text_columns) VALUES
  ('claim_correspondence_dispatch_files', 'member', 'keep', false, true, 4, '{correspondence_id,document_id}', '{}', '{tenant_id,claim_id,document_id}'),
  ('claim_correspondence_dispatch_proofs', 'member', 'keep', false, true, 3, '{correspondence_id}', '{}', '{tenant_id,claim_id,destination,address_source,source_reference,recorded_by}'),
  ('claim_correspondence_observations', 'member', 'keep', false, true, 4, '{id}', '{}', '{tenant_id,claim_id,kind,evidence_document_id,receipt_reference,attestation,correction_reason,recorded_by}'),
  ('claim_document_upload_times', 'member', 'keep', false, true, 3, '{document_id}', '{}', '{tenant_id,document_id}');
--> statement-breakpoint
DROP POLICY privacy_recipient_map_install ON public.privacy_map;
--> statement-breakpoint
DO $map$
DECLARE
  owner_name constant name := 'interdomestik_privacy_owner';
  routine constant regprocedure := 'public.privacy_map_gaps()';
  before_routine pg_proc%ROWTYPE;
  after_routine pg_proc%ROWTYPE;
  definition text;
  migration_owner constant name := current_user;
  caller_row_security constant text := current_setting('row_security');
  temporary_member constant boolean := NOT pg_has_role(current_user, owner_name, 'SET');
  anchor constant text := $anchor$      ('claim_counters', '{tenant_id}', 'tenants', '{id}'),$anchor$;
  new_keys constant text := $keys$
      ('claim_correspondence_dispatch_files', '{tenant_id,claim_id,correspondence_id}', 'claim_correspondence_dispatch_proofs', '{tenant_id,claim_id,correspondence_id}'),
      ('claim_correspondence_dispatch_proofs', '{tenant_id,claim_id,correspondence_id}', 'claim_correspondence', '{tenant_id,claim_id,id}'),
      ('claim_correspondence_observations', '{tenant_id,claim_id,correspondence_id}', 'claim_correspondence_dispatch_proofs', '{tenant_id,claim_id,correspondence_id}'),
      ('claim_document_upload_times', '{tenant_id,document_id}', 'claim_documents', '{tenant_id,id}'),$keys$;
BEGIN
  SELECT * INTO STRICT before_routine FROM pg_proc WHERE oid = routine;
  definition := pg_get_functiondef(routine);
  IF before_routine.proowner <> owner_name::regrole OR before_routine.prosecdef
    OR before_routine.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
    OR md5(definition) <> 'ea77da8c71e5a032d52133788054e1c9'
    OR length(definition) - length(replace(definition, anchor, '')) <> length(anchor)
    OR has_schema_privilege(owner_name, 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Privacy map gap classifier preimage rejected';
  END IF;

  -- The same migration transaction adds four classified keys. Restore ownership and
  -- effective rights before commit, with no new relation grant to either reader.
  IF temporary_member THEN GRANT interdomestik_privacy_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE; END IF;
  GRANT CREATE ON SCHEMA public TO interdomestik_privacy_owner;
  SET LOCAL ROLE interdomestik_privacy_owner;
  -- The reset uses row_security=off. Run the classifier with the privacy owner's SELECT policies.
  SET LOCAL row_security = on;
  EXECUTE replace(definition, anchor, anchor || new_keys);
  IF EXISTS (SELECT FROM public.privacy_map_gaps()) THEN
    RAISE EXCEPTION 'Recipient proof privacy map is incomplete';
  END IF;
  EXECUTE format('SET LOCAL ROLE %I', migration_owner);
  PERFORM set_config('row_security', caller_row_security, true);
  REVOKE CREATE ON SCHEMA public FROM interdomestik_privacy_owner;
  IF temporary_member THEN REVOKE interdomestik_privacy_owner FROM CURRENT_USER GRANTED BY CURRENT_USER; END IF;
  SELECT * INTO STRICT after_routine FROM pg_proc WHERE oid = routine;
  IF ROW(after_routine.oid, after_routine.proowner, after_routine.proacl,
      after_routine.prosecdef, after_routine.proconfig)
    IS DISTINCT FROM ROW(before_routine.oid, before_routine.proowner, before_routine.proacl,
      before_routine.prosecdef, before_routine.proconfig) THEN
    RAISE EXCEPTION 'Privacy map gap classifier posture changed';
  END IF;
END;
$map$;
