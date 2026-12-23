import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { wp18RevisionAudience, wp18RevisionPolicy } from '../release-k1-catalog';
import { sponsorRuntimeRole } from '../release-sponsor-checkpoint';
import type { SeedTransaction } from './index';
import { publicRelations, publicTableInheritance } from './session-checks';

const literalRoles = sql`array(select (case when roles.oid = 0 then 'PUBLIC' else pg_get_userbyid(roles.oid)::text end) collate "C"
          from unnest(p.polroles) roles(oid) order by 1)`;

export function readFirstBuildSchema(tx: SeedTransaction) {
  return readSchema(tx, sql.empty(), literalRoles);
}

// A1's stable label is the migration owner's name already in the fresh-build pin.
// Check the K1 witness and the exact A1 runtime set in the facts' own snapshot.
// Invalid evidence produces NULL even if a damaged policy lists only the owner.
export function readA1RecoverySchema(tx: SeedTransaction) {
  const roles = sql`case when ${sql.raw(wp18RevisionPolicy)} then
          case when (select valid from wp18_audience)
            and array(select grantee from wp18_provisioned order by grantee) =
              array(select oid from pg_catalog.pg_roles where rolname = ${sponsorRuntimeRole})
          then array[current_user::text] end
        else ${literalRoles} end`;
  return readSchema(tx, sql`${sql.raw(wp18RevisionAudience)},`, roles);
}

async function readSchema(
  tx: SeedTransaction,
  witness: typeof literalRoles,
  roles: typeof literalRoles
) {
  const [version] = await tx.execute<{ major: number }>(sql`
    select current_setting('server_version_num')::int / 10000 as major
  `);
  const rows = await tx.execute<{ fact: string }>(sql`
    with relations as (${publicRelations}), ${witness} facts(fact) as (
      select jsonb_build_array('relation', r.relname, r.relkind, r.relpersistence,
        r.relispartition, r.relrowsecurity, r.relforcerowsecurity,
        array(select item from unnest(r.reloptions) item order by item collate "C"))
      from relations r
      union all
      select jsonb_build_array('inheritance', array(
        select edge from (
          select jsonb_build_array(parent_schema, parent_name, child_schema, child_name, child_kind) as edge
          from (${publicTableInheritance}) inheritance_edges
        ) ordered_edges order by edge::text collate "C"
      ))
      union all
      select jsonb_build_array('column', r.relname, a.attname, format_type(a.atttypid, a.atttypmod),
        a.attnotnull, pg_get_expr(d.adbin, d.adrelid), a.attidentity, a.attgenerated,
        case when coll.oid is not null then jsonb_build_array(coll_schema.nspname, coll.collname) end)
      from relations r
      join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
      join pg_catalog.pg_type t on t.oid = a.atttypid
      left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      left join pg_catalog.pg_collation coll on coll.oid = a.attcollation and a.attcollation <> t.typcollation
      left join pg_catalog.pg_namespace coll_schema on coll_schema.oid = coll.collnamespace
      union all
      select jsonb_build_array('constraint', r.relname, c.conname, c.contype,
        pg_get_constraintdef(c.oid), c.convalidated, c.condeferrable, c.condeferred)
      from relations r join pg_constraint c on c.conrelid = r.oid
      union all
      select jsonb_build_array('index', r.relname, i.relname, pg_get_indexdef(i.oid),
        x.indisunique, x.indisvalid, x.indisready)
      from relations r join pg_index x on x.indrelid = r.oid join pg_class i on i.oid = x.indexrelid
      union all
      select jsonb_build_array('trigger', r.relname, t.tgenabled, t.tgtype, n.nspname, p.proname,
        case when t.tgisinternal then c.conname else t.tgname end,
        case when not t.tgisinternal then pg_get_triggerdef(t.oid) end)
      from relations r join pg_trigger t on t.tgrelid = r.oid
      join pg_proc p on p.oid = t.tgfoid join pg_namespace n on n.oid = p.pronamespace
      left join pg_constraint c on c.oid = t.tgconstraint
      union all
      select jsonb_build_array('policy', r.relname, p.polname, p.polcmd, p.polpermissive,
        ${roles},
        pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid))
      from relations r join pg_policy p on p.polrelid = r.oid
      union all
      select jsonb_build_array('routine', p.proname, pg_get_function_identity_arguments(p.oid),
        pg_get_function_result(p.oid), l.lanname, md5(pg_get_functiondef(p.oid)), p.prosecdef, p.provolatile,
        p.proconfig)
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      join pg_language l on l.oid = p.prolang where n.nspname = 'public' and p.prokind in ('f', 'p', 'w')
      union all
      select jsonb_build_array('view', r.relname, pg_get_viewdef(r.oid, true))
      from relations r where r.relkind in ('v', 'm')
      union all
      select jsonb_build_array('rewrite', r.relname, w.rulename, w.ev_type, w.ev_enabled,
        w.is_instead, pg_get_ruledef(w.oid, true))
      from relations r join pg_rewrite w on w.ev_class = r.oid
      union all
      select jsonb_build_array('enum', t.typname,
        array(select e.enumlabel from pg_enum e where e.enumtypid = t.oid order by e.enumsortorder))
      from pg_type t join pg_namespace n on n.oid = t.typnamespace
      where n.nspname = 'public' and t.typtype = 'e'
    )
    select fact::text as fact from facts order by fact::text collate "C"
  `);
  const facts = rows.map(row => row.fact);
  return {
    major: version?.major,
    facts,
    fingerprint: createHash('sha256').update(JSON.stringify(facts)).digest('hex'),
  };
}
