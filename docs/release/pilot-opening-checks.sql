-- WP-10, the queries of the opening (DIRECTION, "Done when" of WP-10). Read-only: one SELECT.
-- Run it with the release owner connection of the database that is about to open, never with the
-- application's connection: it is refused, and a row policy would hide other tenants. It passes when
-- it returns no row.
-- Each row names the failed check and, where one applies, the user id (no name, no e-mail).
-- Only the five pilot roles can be granted once the binding is armed (migration 0126).
SELECT 'pilot_roles_not_armed' AS "check", NULL::text AS user_id
 WHERE NOT EXISTS (SELECT FROM public.pilot_role_binding WHERE legacy_role_writers_closed)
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
  JOIN public.pilot_role_binding AS binding ON binding.tenant_id = held.tenant_id
 WHERE public.k1_role_allowed(held.role) IS NOT TRUE;
