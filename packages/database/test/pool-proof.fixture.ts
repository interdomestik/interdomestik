import type postgres from 'postgres';

type Observer = {
  overlap(name: string, cap: number): number;
  inject(admin: postgres.Sql, rls: postgres.Sql, login: string, database: string): void;
  ready(): Promise<void>;
  reset(): Promise<void>;
};
const realm = globalThis as typeof globalThis & {
  __poolProof?: Observer;
  queryClientAdmin?: postgres.Sql;
  queryClientRls?: postgres.Sql;
};
function observer() {
  if (process.env.REQUIRE_RLS_POOL_OF_ONE === '1' && !realm.__poolProof)
    throw new Error('pool-proof: missing bootstrap');
  return realm.__poolProof;
}
export function overlap(name: string, cap: number) {
  const proof = observer();
  if (proof) return proof.overlap(name, cap);
  process.env.DB_MAX_CONNECTIONS = String(cap);
  return cap;
}
export function injectClients(
  admin: postgres.Sql,
  rls: postgres.Sql,
  login: string,
  database: string
) {
  const proof = observer();
  if (proof) proof.inject(admin, rls, login, database);
  else Object.assign(realm, { queryClientAdmin: admin, queryClientRls: rls });
}
export async function resetClients() {
  const proof = observer();
  if (proof) await proof.reset();
  else {
    delete realm.queryClientAdmin;
    delete realm.queryClientRls;
  }
}
export function observedPair() {
  return observer()?.ready();
}
export function clearUnusedClients() {
  if (!observer()) {
    delete realm.queryClientAdmin;
    delete realm.queryClientRls;
  } else if (realm.queryClientAdmin || realm.queryClientRls)
    throw new Error('pool-proof: previous pair still live');
}

/** For fixtures that load the kernel's own pools instead of injecting scratch clients. */
export async function closeApplicationPools() {
  const pools = new Set([realm.queryClientAdmin, realm.queryClientRls]);
  try {
    await resetClients();
  } finally {
    await Promise.all([...pools].map(pool => pool?.end({ timeout: 5 })));
  }
}
