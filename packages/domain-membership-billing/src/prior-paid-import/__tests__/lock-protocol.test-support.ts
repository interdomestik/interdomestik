import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { quoteIdentifier } from '../../../../database/test/rls-test-connection';

assert.ok(process.env.VITEST, 'B2a lock protocol requires the test runner');

export async function installLockProtocol(
  db: postgres.Sql | postgres.TransactionSql,
  owner: string
) {
  await db.unsafe(`
    create function b2a.prepare_protocol(authorities text[],roots text[],periods text[],read_roots boolean) returns jsonb
      language plpgsql security definer set search_path=pg_catalog set row_security=on as $$
    declare principal b2a.principals; authority_keys bigint[]; root_keys bigint[]; period_keys bigint[]; key bigint;
    begin
      if current_setting('transaction_isolation')<>'read committed' then return '{"ok":false,"code":"isolation_required"}'; end if;
      select * into principal from b2a.principals where login=session_user and login_oid=(select usesysid from pg_stat_activity where pid=pg_backend_pid()) and exists(select from pg_roles where oid=login_oid and rolname=session_user);
      if principal.actor_id is null or principal.expires_at<=clock_timestamp() or principal.tenant_id=''
        or not exists (select from public."user" u where u.id=principal.actor_id and u.tenant_id=principal.tenant_id and u.role=principal.role_name)
        or authorities is null or roots is null or periods is null or cardinality(authorities)>500 or cardinality(roots)=0 or cardinality(roots)>500 or cardinality(periods)>500
        or exists (select from unnest(authorities||roots||periods) x where x is null or x='' or length(x)>256)
        or exists (select from pg_locks where pid=pg_backend_pid() and locktype='advisory' and granted) then return '{"ok":false,"code":"forbidden"}'; end if;
      select array_agg(k order by k) into authority_keys from (select distinct hashtextextended('authority:'||x,0) k from unnest(authorities) x) q;
      select array_agg(k order by k) into root_keys from (select distinct hashtextextended(b2a.root_key(principal.tenant_id,x),0) k from unnest(roots) x) q;
      select array_agg(k order by k) into period_keys from (select distinct hashtextextended('["wp07:eligibility:period",'||to_json(principal.tenant_id)::text||','||to_json(x)::text||']',0) k from unnest(periods) x) q;
      foreach key in array coalesce(authority_keys,'{}') loop perform pg_advisory_xact_lock_shared(key); end loop;
      foreach key in array coalesce(root_keys,'{}') loop if read_roots then perform pg_advisory_xact_lock_shared(key); else perform pg_advisory_xact_lock(key); end if; end loop;
      foreach key in array coalesce(period_keys,'{}') loop if read_roots then perform pg_advisory_xact_lock_shared(key); else perform pg_advisory_xact_lock(key); end if; end loop;
      insert into b2a.lock_leases values (pg_backend_pid(),txid_current(),session_user,
        coalesce(authority_keys,'{}'),coalesce(root_keys,'{}'),coalesce(period_keys,'{}'),read_roots);
      return '{"ok":true}';
    exception when others then return '{"ok":false,"code":"invalid"}'; end $$;
    create function b2a.has_lock(key text,mode_name text) returns boolean language sql volatile
      set search_path=pg_catalog as $$select exists (
        select from b2a.lock_leases lease where lease.backend_pid=pg_backend_pid()
        and lease.transaction_id=txid_current() and lease.login=session_user
        and ((mode_name='ShareLock' and (hashtextextended(key,0)=any(lease.authority_keys) or (lease.shared_roots and hashtextextended(key,0)=any(lease.root_keys||lease.period_keys))))
          or (mode_name='ExclusiveLock' and not lease.shared_roots and hashtextextended(key,0)=any(lease.root_keys||lease.period_keys)))
        and exists (select from pg_locks where locktype='advisory' and pid=pg_backend_pid() and objsubid=1
          and classid=((hashtextextended(key,0)>>32)&4294967295)::oid and objid=(hashtextextended(key,0)&4294967295)::oid
          and mode=mode_name and granted)
        and not exists (select from pg_locks l where l.locktype='advisory' and l.pid=pg_backend_pid() and l.granted
          and not exists (select from unnest(lease.authority_keys||lease.root_keys||lease.period_keys) k
            where l.objsubid=1 and l.classid=((k>>32)&4294967295)::oid and l.objid=(k&4294967295)::oid
              and ((l.mode='ShareLock' and (k=any(lease.authority_keys) or (lease.shared_roots and k=any(lease.root_keys||lease.period_keys))))
                or (l.mode='ExclusiveLock' and not lease.shared_roots and k=any(lease.root_keys||lease.period_keys)))))
      )$$;
    create function b2a.prepare(authorities text[],roots text[],periods text[] default '{}') returns jsonb
      language sql security definer set search_path=pg_catalog set row_security=on
      as $$select b2a.prepare_protocol(authorities,roots,periods,false)$$;
    create function b2a.prepare_reader(roots text[],periods text[]) returns jsonb
      language sql security definer set search_path=pg_catalog set row_security=on
      as $$select b2a.prepare_protocol('{}',roots,periods,true)$$;
    alter function b2a.prepare_protocol(text[],text[],text[],boolean) owner to ${quoteIdentifier(owner)};
    alter function b2a.prepare_reader(text[],text[]) owner to ${quoteIdentifier(owner)};
    revoke all on function b2a.prepare_protocol(text[],text[],text[],boolean),b2a.prepare_reader(text[],text[]) from public;
    alter function b2a.prepare(text[],text[],text[]) owner to ${quoteIdentifier(owner)};
    alter function b2a.has_lock(text,text) owner to ${quoteIdentifier(owner)};
    revoke all on function b2a.prepare(text[],text[],text[]),b2a.has_lock(text,text) from public;
  `);
}
