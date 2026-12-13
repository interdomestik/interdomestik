import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { inspectMigrationLedgerCatalog } from '../migration-ledger-catalog';
import { refuse } from './contract';
import type { Root } from './inventory';

type Address = { classid: string; oid: string };
const addressKey = ({ classid, oid }: Address) => `${classid}/${oid}`;

type Closure = {
  objects: Address[];
  digest: string;
};

export async function readResetClosure(sql: Session, roots: readonly Root[]): Promise<Closure> {
  if ((await inspectMigrationLedgerCatalog(sql)) !== 'table_present') refuse('CATALOG_DRIFT');
  const [result] = await sql<
    {
      objects: Address[];
      digest: string;
      safe: boolean;
    }[]
  >`
    WITH RECURSIVE managed AS (
      SELECT classid::oid, oid AS objid
      FROM pg_catalog.jsonb_to_recordset(${JSON.stringify(roots)}::text::jsonb) AS x(classid text, oid oid)
      UNION SELECT 'pg_catalog.pg_class'::regclass::oid, 'drizzle.__drizzle_migrations'::regclass::oid
      UNION SELECT 'pg_catalog.pg_namespace'::regclass::oid, 'drizzle'::regnamespace::oid
    ), closure(classid,objid,objsubid) AS (
      SELECT classid,objid,0 FROM managed
      UNION
      SELECT d.classid,d.objid,d.objsubid FROM closure c JOIN pg_catalog.pg_depend d
        ON (d.refclassid,d.refobjid) = (c.classid,c.objid)
        AND (c.objsubid = 0 OR d.refobjsubid = c.objsubid)
      WHERE d.deptype IN ('a','i')
    ), ledger(classid,objid,objsubid) AS (
      SELECT 'pg_catalog.pg_class'::regclass::oid,'drizzle.__drizzle_migrations'::regclass::oid,0
      UNION
      SELECT d.classid,d.objid,d.objsubid FROM ledger c JOIN pg_catalog.pg_depend d
        ON (d.refclassid,d.refobjid) = (c.classid,c.objid)
        AND (c.objsubid = 0 OR d.refobjsubid = c.objsubid)
      WHERE d.deptype IN ('a','i')
    ), outgoing AS (
      SELECT d.* FROM pg_catalog.pg_depend d WHERE EXISTS (
        SELECT 1 FROM closure c WHERE (d.classid,d.objid) = (c.classid,c.objid)
          AND (c.objsubid = 0 OR d.objsubid = c.objsubid))
    ), incoming AS (
      SELECT d.* FROM pg_catalog.pg_depend d WHERE EXISTS (
        SELECT 1 FROM closure c WHERE (d.refclassid,d.refobjid) = (c.classid,c.objid)
          AND (c.objsubid = 0 OR d.refobjsubid = c.objsubid))
    )
    SELECT (SELECT jsonb_agg(jsonb_build_object('classid',classid::text,'oid',objid::text)
        ORDER BY classid,objid) FROM (SELECT DISTINCT classid,objid FROM closure) x) AS objects,
      pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_object(
        'objects',(SELECT jsonb_agg(to_jsonb(c) ORDER BY classid,objid,objsubid) FROM closure c),
        'edges',(SELECT jsonb_agg(to_jsonb(d) ORDER BY
          classid,objid,objsubid,refclassid,refobjid,refobjsubid,deptype)
          FROM (SELECT * FROM outgoing UNION SELECT * FROM incoming) d)
      )::text,'UTF8')),'hex') AS digest,
      NOT EXISTS (SELECT 1 FROM incoming d WHERE NOT EXISTS (
        SELECT 1 FROM closure c WHERE (d.classid,d.objid) = (c.classid,c.objid)
          AND (c.objsubid = 0 OR d.objsubid = c.objsubid)))
      AND NOT EXISTS (SELECT 1 FROM outgoing WHERE deptype IN ('e','x','P','S'))
      AND NOT EXISTS (
        SELECT 1 FROM closure c WHERE c.classid NOT IN (
          'pg_catalog.pg_class'::regclass,'pg_catalog.pg_namespace'::regclass,
          'pg_catalog.pg_type'::regclass,'pg_catalog.pg_proc'::regclass,
          'pg_catalog.pg_attrdef'::regclass,'pg_catalog.pg_constraint'::regclass,
          'pg_catalog.pg_rewrite'::regclass,'pg_catalog.pg_policy'::regclass,
          'pg_catalog.pg_trigger'::regclass,'pg_catalog.pg_statistic_ext'::regclass))
      AND NOT EXISTS (
        SELECT 1 FROM closure c CROSS JOIN LATERAL
          pg_catalog.pg_identify_object(c.classid,c.objid,c.objsubid) AS i
        WHERE i.schema IS NOT NULL AND i.schema NOT IN ('public','drizzle','pg_toast')
          AND c.classid <> 'pg_catalog.pg_trigger'::regclass)
      AND NOT EXISTS (
        SELECT 1 FROM incoming d WHERE d.refclassid = 'pg_catalog.pg_namespace'::regclass
          AND d.refobjid = 'drizzle'::regnamespace AND NOT EXISTS (
          SELECT 1 FROM ledger l WHERE (l.classid,l.objid) = (d.classid,d.objid)))
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_event_trigger) AS safe`;
  if (result?.safe !== true) refuse('CATALOG_DRIFT');
  return result;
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
