export const consumptionLock = 446713;

export const pauseAtConsumption = `create function test_privacy_after_consume() returns trigger
language plpgsql as $$ begin
  perform pg_advisory_xact_lock(${consumptionLock});
  return null;
end; $$;
create trigger test_privacy_after_consume after update of roles_checked_binding on public.privacy_requests
for each row when (old.roles_checked_binding is not null and new.roles_checked_binding is null)
execute function test_privacy_after_consume()`;

export const removeConsumptionPause =
  'drop trigger test_privacy_after_consume on public.privacy_requests; drop function test_privacy_after_consume()';
