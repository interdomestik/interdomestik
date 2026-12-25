-- WP-10, the queries of the opening (DIRECTION, "Done when" of WP-10). Read-only: one SELECT.
-- Parameters: $1 the approved pilot tenant id, $2 its approved branch id. Take both from the release
-- approval, never from the database that is checked. In psql: \bind 'TENANT' 'BRANCH' and then
-- \i docs/release/pilot-opening-checks.sql
-- Run it with the release owner connection of the database that is about to open, never with the
-- application's connection: it is refused, and a row policy would hide other tenants. It passes when
-- it returns no row.
-- Each row names the failed check and, where one applies, the user id (no name, no e-mail).
WITH expected AS (SELECT $1::text AS tenant_id, $2::text AS branch_id)
-- Only the five pilot roles can be granted once the binding is armed (migration 0126), and only for
-- the tenant and branch that were approved. An empty parameter is never armed.
SELECT 'pilot_roles_not_armed' AS "check", NULL::text AS user_id
  FROM expected
 WHERE NOT EXISTS (
   SELECT FROM public.pilot_role_binding AS binding
    WHERE binding.legacy_role_writers_closed
      AND (binding.tenant_id, binding.branch_id) = (expected.tenant_id, expected.branch_id))
UNION ALL
-- Every other binding, also a second one beside the approved one.
SELECT 'binding_of_another_pilot', NULL
  FROM public.pilot_role_binding AS binding, expected
 WHERE (binding.tenant_id, binding.branch_id)
       IS DISTINCT FROM (expected.tenant_id, expected.branch_id)
UNION ALL
SELECT 'more_than_one_binding', NULL
 WHERE (SELECT count(*) FROM public.pilot_role_binding) > 1
UNION ALL
-- MAIN-21: no user row carries the mark "classification pending" at the opening.
SELECT 'classification_pending', id
  FROM public."user"
 WHERE tenant_classification_pending
UNION ALL
SELECT 'role_outside_the_five', held.user_id
  FROM (
    SELECT tenant_id, id AS user_id, role FROM public."user"
    UNION
    SELECT tenant_id, user_id, role FROM public.user_roles
  ) AS held
  JOIN expected ON expected.tenant_id = held.tenant_id
 WHERE public.k1_role_allowed(held.role) IS NOT TRUE;
