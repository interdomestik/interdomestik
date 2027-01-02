// Hosted fixtures have real private objects. Never import the local row-only seed.
const ksA = ['KS_ANCHOR', 'KS_OTHER_MEMBER', 'KS_PEER_STAFF', 'KS_UNASSIGNED'] as const;
const ks = [...ksA, 'KS_OTHER_BRANCH'] as const;
const mk = ['MK_FOREIGN_TENANT', 'MK_ASSIGNED'] as const;
const pilot = ['PILOT_ASSIGNED', 'PILOT_OTHER_CLIENT'] as const;
export const resources = [...ks, ...mk, ...pilot] as const;
export type Resource = (typeof resources)[number];

export function home(key: Resource) {
  if (key.startsWith('KS_')) return 'tenant_ks';
  return key.startsWith('MK_') ? 'tenant_mk' : 'pilot-mk';
}

function row(tenant: ReturnType<typeof home>, role: string, allowed: readonly Resource[] = []) {
  const locale = { tenant_ks: 'sq', tenant_mk: 'mk', 'pilot-mk': 'en' }[tenant];
  return { tenant, locale, role, allowed };
}

export const actors = {
  KS_ADMIN: row('tenant_ks', 'tenant_admin', ks),
  GLOBAL_SUPPORT: row('tenant_ks', 'global_support', ks),
  KS_BRANCH_MANAGER: row('tenant_ks', 'branch_manager'),
  KS_STAFF: row('tenant_ks', 'staff', ['KS_ANCHOR', 'KS_OTHER_MEMBER', 'KS_OTHER_BRANCH']),
  KS_STAFF_UNASSIGNED: row('tenant_ks', 'staff', ['KS_PEER_STAFF']),
  KS_AGENT: row('tenant_ks', 'agent'),
  KS_AGENT_INACTIVE_LINK: row('tenant_ks', 'agent'),
  KS_MEMBER: row('tenant_ks', 'member', ['KS_ANCHOR', 'KS_UNASSIGNED']),
  KS_MEMBER_EMPTY: row('tenant_ks', 'member'),
  KS_MEMBER_A2: row('tenant_ks', 'member', ['KS_OTHER_MEMBER']),
  SUPER_ADMIN: row('tenant_mk', 'super_admin', mk),
  MK_ADMIN: row('tenant_mk', 'admin', mk),
  MK_BRANCH_MANAGER: row('tenant_mk', 'branch_manager'),
  MK_STAFF: row('tenant_mk', 'staff', ['MK_ASSIGNED']),
  MK_STAFF_2: row('tenant_mk', 'staff'),
  MK_AGENT: row('tenant_mk', 'agent'),
  MK_MEMBER: row('tenant_mk', 'member', mk),
  AUDITOR: row('tenant_mk', 'auditor'),
  PILOT_MK_ADMIN: row('pilot-mk', 'admin', pilot),
  PILOT_MK_STAFF: row('pilot-mk', 'staff', ['PILOT_ASSIGNED']),
  PILOT_MK_AGENT: row('pilot-mk', 'agent'),
  PILOT_MK_AGENT_2: row('pilot-mk', 'agent'),
  PILOT_MK_MEMBER: row('pilot-mk', 'member', ['PILOT_ASSIGNED']),
  KS_STALE: row('tenant_ks', 'member'),
};
export type Actor = keyof typeof actors;
export const actorNames = Object.keys(actors) as Actor[];

export function decision(actor: Actor, resource: Resource) {
  if (actor === 'KS_STALE') return 'stale';
  const { allowed, role } = actors[actor];
  if (role === 'agent') return 'conceal';
  return allowed.includes(resource) ? 'allow' : 'deny';
}

export function coverage() {
  return actorNames.map(actor => ({
    actor,
    tenant: actors[actor].tenant,
    role: actors[actor].role,
    targets: resources.map(key => ({ key, tenant: home(key), outcome: decision(actor, key) })),
  }));
}
export const transfers = [
  'signed',
  'failed-upload',
  'lost-confirmation',
  'overwrite',
  'multipart',
] as const;
export type Transfer = (typeof transfers)[number];
