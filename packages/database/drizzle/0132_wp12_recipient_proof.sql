ALTER TABLE public.claim_documents ADD COLUMN uploaded_at timestamp (3) with time zone;
COMMENT ON COLUMN public.claim_documents.uploaded_at IS
  'Privacy classification: member case-document time. NULL for rows predating migration 0132.';
--> statement-breakpoint
CREATE FUNCTION public.claim_document_upload_time() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.uploaded_at := date_trunc('milliseconds', clock_timestamp());
    RETURN NEW;
  END IF;
  IF NEW.uploaded_at IS DISTINCT FROM OLD.uploaded_at THEN
    RAISE EXCEPTION USING ERRCODE = 'P1205', MESSAGE = 'Document upload time is immutable';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_document_upload_time() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER claim_document_stamp_upload BEFORE INSERT ON public.claim_documents
  FOR EACH ROW EXECUTE FUNCTION public.claim_document_upload_time();
CREATE TRIGGER claim_document_freeze_upload AFTER UPDATE ON public.claim_documents
  FOR EACH ROW EXECUTE FUNCTION public.claim_document_upload_time();
ALTER TABLE public.claim_documents ENABLE ALWAYS TRIGGER claim_document_stamp_upload;
ALTER TABLE public.claim_documents ENABLE ALWAYS TRIGGER claim_document_freeze_upload;
