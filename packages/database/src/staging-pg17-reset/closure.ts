import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { inspectMigrationLedgerCatalog } from '../migration-ledger-catalog';
import { refuse } from './contract';
import {
  addressKey,
  classifyResetDependencies,
  type Address,
  type CatalogEdge,
  type CatalogObject,
  type DropStep,
} from './dependency-plan';
import type { Root } from './inventory';

type Closure = { objects: Address[]; digest: string; steps: DropStep[] };

export async function readResetClosure(sql: Session, roots: readonly Root[]): Promise<Closure> {
  if ((await inspectMigrationLedgerCatalog(sql)) !== 'table_present') refuse('CATALOG_DRIFT');
  const [result] = await sql<
    {
      objects: CatalogObject[];
      edges: CatalogEdge[];
      digest: string;
      safe: boolean;
    }[]
  >`
    WITH RECURSIVE closure(classid,objid,objsubid) AS (
      SELECT classid::oid,oid,0
      FROM pg_catalog.jsonb_to_recordset(${JSON.stringify(roots)}::text::jsonb) AS x(classid text, oid oid)
      UNION
      SELECT d.classid,d.objid,d.objsubid FROM closure c JOIN pg_catalog.pg_depend d
        ON (d.refclassid,d.refobjid) = (c.classid,c.objid)
        AND (c.objsubid = 0 OR d.refobjsubid = c.objsubid)
      WHERE d.deptype IN ('n','a','i')
    ), addresses AS (
      SELECT DISTINCT classid,objid FROM closure
    ), outgoing AS (
      SELECT d.* FROM pg_catalog.pg_depend d WHERE EXISTS (
        SELECT 1 FROM closure c WHERE (d.classid,d.objid) = (c.classid,c.objid)
          AND (c.objsubid = 0 OR d.objsubid = c.objsubid))
    ), incoming AS (
      SELECT d.* FROM pg_catalog.pg_depend d WHERE EXISTS (
        SELECT 1 FROM closure c WHERE (d.refclassid,d.refobjid) = (c.classid,c.objid)
          AND (c.objsubid = 0 OR d.refobjsubid = c.objsubid))
    ), shared_outgoing AS (
      SELECT d.* FROM pg_catalog.pg_shdepend d
      JOIN pg_catalog.pg_database db ON db.oid = d.dbid AND db.datname = pg_catalog.current_database()
      WHERE EXISTS (SELECT 1 FROM closure c WHERE (d.classid,d.objid) = (c.classid,c.objid)
        AND (c.objsubid = 0 OR d.objsubid = c.objsubid))
    ), objects AS (
      SELECT a.classid::text AS classid,a.objid::text AS oid,
        coalesce(rel.relkind IN ('i','t','S') AND rel.relpersistence = 'p'
          AND n.nspname IN ('public','drizzle','pg_toast'),
          typ.oid IS NOT NULL AND n.nspname IN ('public','drizzle','pg_toast'),
          false) OR parent.oid IS NOT NULL AS implicit,
        CASE WHEN parent.oid IS NOT NULL THEN jsonb_build_object(
          'classid','pg_catalog.pg_class'::regclass::oid::text,'oid',parent.oid::text) END AS parent,
        CASE
          WHEN pol.oid IS NOT NULL THEN pg_catalog.format('DROP POLICY %I ON %I.%I RESTRICT',
            pol.polname,pn.nspname,parent.relname)
          WHEN rw.rulename <> '_RETURN' THEN pg_catalog.format('DROP RULE %I ON %I.%I RESTRICT',
            rw.rulename,pn.nspname,parent.relname)
          WHEN NOT tg.tgisinternal AND tg.tgconstraint = 0 THEN
            pg_catalog.format('DROP TRIGGER %I ON %I.%I RESTRICT',tg.tgname,pn.nspname,parent.relname)
          WHEN parent.oid IS NOT NULL AND con.contype IN ('f','c') AND con.conparentid = 0 THEN
            pg_catalog.format('ALTER TABLE ONLY %I.%I DROP CONSTRAINT %I RESTRICT',
              pn.nspname,parent.relname,con.conname)
        END AS detach
      FROM addresses a
      LEFT JOIN pg_catalog.pg_class rel ON a.classid = 'pg_catalog.pg_class'::regclass AND a.objid = rel.oid
      LEFT JOIN pg_catalog.pg_type typ ON a.classid = 'pg_catalog.pg_type'::regclass AND a.objid = typ.oid
      LEFT JOIN pg_catalog.pg_namespace n ON n.oid = coalesce(rel.relnamespace,typ.typnamespace)
      LEFT JOIN pg_catalog.pg_policy pol ON a.classid = 'pg_catalog.pg_policy'::regclass AND a.objid = pol.oid
      LEFT JOIN pg_catalog.pg_rewrite rw ON a.classid = 'pg_catalog.pg_rewrite'::regclass AND a.objid = rw.oid
      LEFT JOIN pg_catalog.pg_trigger tg ON a.classid = 'pg_catalog.pg_trigger'::regclass AND a.objid = tg.oid
      LEFT JOIN pg_catalog.pg_constraint con ON a.classid = 'pg_catalog.pg_constraint'::regclass AND a.objid = con.oid
      LEFT JOIN pg_catalog.pg_attrdef def ON a.classid = 'pg_catalog.pg_attrdef'::regclass AND a.objid = def.oid
      LEFT JOIN pg_catalog.pg_statistic_ext st ON a.classid = 'pg_catalog.pg_statistic_ext'::regclass
        AND a.objid = st.oid
      LEFT JOIN pg_catalog.pg_class parent ON parent.oid =
        coalesce(pol.polrelid,rw.ev_class,tg.tgrelid,con.conrelid,def.adrelid,st.stxrelid)
      LEFT JOIN pg_catalog.pg_namespace pn ON pn.oid = parent.relnamespace
    )
    SELECT (SELECT jsonb_agg(to_jsonb(x) ORDER BY classid,oid) FROM objects x) AS objects,
      (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'dependent',jsonb_build_object('classid',classid::text,'oid',objid::text,'subid',objsubid),
        'referenced',jsonb_build_object('classid',refclassid::text,'oid',refobjid::text,'subid',refobjsubid),
        'kind',deptype)), '[]') FROM outgoing) AS edges,
      pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_object(
        'objects',(SELECT jsonb_agg(to_jsonb(c) ORDER BY classid,objid,objsubid) FROM closure c),
        'edges',(SELECT jsonb_agg(to_jsonb(d) ORDER BY
          classid,objid,objsubid,refclassid,refobjid,refobjsubid,deptype) FROM outgoing d),
        'shared',(SELECT jsonb_agg(to_jsonb(d) ORDER BY
          dbid,classid,objid,objsubid,refclassid,refobjid,deptype) FROM shared_outgoing d)
      )::text,'UTF8')),'hex') AS digest,
      NOT EXISTS (SELECT 1 FROM incoming WHERE deptype NOT IN ('n','a','i'))
      AND NOT EXISTS (SELECT 1 FROM outgoing WHERE deptype NOT IN ('n','a','i'))
      -- Shared references have no column address; their targets (roles and tablespaces)
      -- are preserved. Edges from other databases must also veto a reached shared object.
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_shdepend d JOIN closure c
        ON (d.refclassid,d.refobjid) = (c.classid,c.objid) AND c.objsubid = 0)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_event_trigger) AS safe`;
  if (result?.safe !== true) refuse('DEPENDENCY_REFUSED');
  const { objects, edges, digest } = result;
  return { objects, digest, steps: classifyResetDependencies(roots, objects, edges) };
}

export function closureContains(closure: Closure, item: Address) {
  return closure.objects.some(object => addressKey(object) === addressKey(item));
}

export async function requireClosureRemoved(sql: Session, closure: Closure) {
  const [state] = await sql<{ absent: boolean }[]>`
    WITH removed AS (SELECT classid::oid,oid FROM pg_catalog.jsonb_to_recordset(
      ${JSON.stringify(closure.objects)}::text::jsonb) AS x(classid text,oid oid))
    SELECT NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_depend d JOIN removed x
      ON (d.classid,d.objid) = (x.classid,x.oid) OR (d.refclassid,d.refobjid) = (x.classid,x.oid)
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_shdepend d JOIN removed x
      ON (d.classid,d.objid) = (x.classid,x.oid)
      JOIN pg_catalog.pg_database db ON db.oid = d.dbid
      WHERE db.datname = pg_catalog.current_database()
    ) AS absent`;
  if (state?.absent !== true) refuse('CATALOG_DRIFT');
}
