-- WP-10, suspension trigger (c) for imported members (DIRECTION 6.4). Read-only: one SELECT.
-- The application may not read membership_periods, so the release owner runs this with the release
-- owner connection; the application's connection is refused. It passes when it returns no row.
-- Each row names a period that covers today and does not meet the test of an imported member: a
-- fulfilled row for this member and this end day, with its proof, from an approved list whose
-- approval was not withdrawn. Only the period id is shown (no name, no member id).
SELECT 'imported_period_without_approved_record' AS "check", period.tenant_id, period.id AS period_id
  FROM public.membership_periods AS period
 WHERE (now() AT TIME ZONE 'Europe/Skopje')::date >= period.starts_on
   AND (now() AT TIME ZONE 'Europe/Skopje')::date < period.ends_before
   AND NOT EXISTS (
     SELECT FROM public.membership_import_rows AS record
       JOIN public.membership_import_lists AS list
         ON (list.tenant_id, list.legal_entity_id, list.id)
          = (record.tenant_id, record.legal_entity_id, record.list_id)
      WHERE record.tenant_id = period.tenant_id
        AND record.period_origin_ref = 'period:' || period.id::text
        AND record.fulfillment_state = 'fulfilled'
        AND record.member_user_id = period.member_user_id
        AND record.member_verified_at IS NOT NULL
        AND record.evidence_ref IS NOT NULL
        AND record.source_paid_through + 1 = period.ends_before
        AND list.decision = 'approved'
        AND list.decided_digest = list.digest
        AND 'approved' = (
          SELECT journal.event_kind FROM public.membership_prior_paid_list_revisions AS journal
           WHERE (journal.tenant_id, journal.legal_entity_id, journal.list_id)
               = (list.tenant_id, list.legal_entity_id, list.id)
           ORDER BY journal.revision DESC LIMIT 1)
   )
 ORDER BY period.tenant_id, period.id;
