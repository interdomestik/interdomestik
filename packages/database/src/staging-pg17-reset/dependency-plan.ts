import { executor, refuse } from './contract';
import type { Root } from './inventory';

export type Address = { classid: string; oid: string };
export const addressKey = ({ classid, oid }: Address) => `${classid}/${oid}`;

export type CatalogObject = Address & {
  schema: string | null;
  ledgerMember: boolean;
  implicit: boolean;
  parent: Address | null;
  detach: string | null;
};

export type CatalogEdge = {
  dependent: Address & { subid: number };
  referenced: Address & { subid: number };
  kind: string;
};

export type DropStep = { roots: Root[] } | { detach: string };
type Edge = { dependent: string; referenced: string; kind: string };

function rootGroup(root: Root) {
  // PostgreSQL accepts mutually referencing public tables in a single RESTRICT command.
  if (root.kind === 'r' && root.schema === 'public') return 'tables';
  // Use one temporary SET grant per reviewed foreign owner for all of its routines.
  if (root.kind === 'f' && root.owner !== executor) return `owner/${root.owner}`;
  return addressKey(root);
}

function indexOwnership(edges: readonly Edge[]) {
  const ownership = new Map<string, Edge[]>();
  for (const edge of edges) {
    if (edge.kind !== 'a' && edge.kind !== 'i') continue;
    const existing = ownership.get(edge.dependent);
    if (existing) existing.push(edge);
    else ownership.set(edge.dependent, [edge]);
  }
  return ownership;
}

function resolveGroups(
  objects: ReadonlyMap<string, CatalogObject>,
  explicit: ReadonlyMap<string, string>,
  ownership: ReturnType<typeof indexOwnership>
) {
  const resolved = new Map(explicit);
  const visiting = new Set<string>();
  function resolve(key: string): string {
    const known = resolved.get(key);
    if (known) return known;
    const object = objects.get(key);
    if (!object?.implicit || visiting.has(key)) refuse('DEPENDENCY_REFUSED');
    // An expression can reference a reset table while belonging to a preserved relation.
    if (object.parent && !explicit.has(addressKey(object.parent))) refuse('DEPENDENCY_REFUSED');
    visiting.add(key);
    const owners = ownership.get(key) ?? [];
    const internal = owners.filter(edge => edge.kind === 'i');
    const groups = new Set(
      (internal.length ? internal : owners).map(edge => resolve(edge.referenced))
    );
    const [group] = groups;
    if (groups.size !== 1 || group === 'schema') refuse('DEPENDENCY_REFUSED');
    visiting.delete(key);
    resolved.set(key, group);
    return group;
  }
  for (const key of objects.keys()) resolve(key);
  return resolved;
}

function indexPrerequisites(
  steps: ReadonlyMap<string, DropStep>,
  edges: readonly Edge[],
  groups: ReadonlyMap<string, string>
) {
  const prerequisites = new Map([...steps.keys()].map(key => [key, new Set<string>()]));
  for (const edge of edges) {
    const from = groups.get(edge.dependent);
    const to = groups.get(edge.referenced);
    if (from && to && from !== to) prerequisites.get(to)?.add(from);
  }
  return prerequisites;
}

function dependencyOrder(
  steps: ReadonlyMap<string, DropStep>,
  edges: readonly Edge[],
  groups: ReadonlyMap<string, string>
) {
  const prerequisites = indexPrerequisites(steps, edges, groups);
  const ordered: DropStep[] = [];
  while (prerequisites.size) {
    const ready = [...prerequisites].filter(([, dependencies]) => dependencies.size === 0);
    if (!ready.length) break;
    for (const [key] of ready) {
      const step = steps.get(key);
      if (!step) refuse('DEPENDENCY_REFUSED');
      ordered.push(step);
      prerequisites.delete(key);
    }
    for (const dependencies of prerequisites.values()) {
      for (const [key] of ready) dependencies.delete(key);
    }
  }
  return { ordered, pending: prerequisites };
}

function isReviewedNamespace({ schema, ledgerMember }: CatalogObject) {
  if (schema === 'drizzle') return ledgerMember;
  return schema === 'public' || schema === 'pg_toast';
}

export function classifyResetDependencies(
  roots: readonly Root[],
  objects: readonly CatalogObject[],
  dependencies: readonly CatalogEdge[]
): DropStep[] {
  if (!objects.every(isReviewedNamespace)) refuse('DEPENDENCY_REFUSED');
  const nodes = new Map(objects.map(object => [addressKey(object), object]));
  // The catalog walk matches column addresses. Ordering projects those addresses to DDL objects.
  const edges = dependencies
    .map(edge => ({
      dependent: addressKey(edge.dependent),
      referenced: addressKey(edge.referenced),
      kind: edge.kind,
    }))
    .filter(edge => edge.dependent !== edge.referenced);
  const steps = new Map<string, DropStep>();
  const explicit = new Map<string, string>();
  for (const root of roots) {
    const key = root.kind === 'n' ? 'schema' : rootGroup(root);
    explicit.set(addressKey(root), key);
    const step = steps.get(key);
    if (step && 'roots' in step) step.roots.push(root);
    else steps.set(key, { roots: [root] });
  }
  const ownership = indexOwnership(edges);
  const groups = resolveGroups(nodes, explicit, ownership);
  const { ordered, pending } = dependencyOrder(steps, edges, groups);
  if (!pending.size) return ordered;

  // A table can own a policy, rule, trigger or constraint that depends on a function
  // which itself needs the table. Detach reviewed, independently droppable objects
  // to break that cycle. An unresolved cycle still refuses before any DDL.
  for (const { dependent, referenced, kind } of edges) {
    const detach = nodes.get(dependent)?.detach;
    const from = groups.get(dependent);
    const to = groups.get(referenced);
    if (kind !== 'n' || !detach || !from || !to || explicit.has(dependent)) continue;
    if (!pending.get(to)?.has(from)) continue;
    explicit.set(dependent, dependent);
    steps.set(dependent, { detach });
  }
  const retried = dependencyOrder(steps, edges, resolveGroups(nodes, explicit, ownership));
  if (retried.pending.size) refuse('DEPENDENCY_REFUSED');
  return retried.ordered;
}
