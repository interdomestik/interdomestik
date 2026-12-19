import { E2E_USERS } from '@interdomestik/database';
import type { TestInfo } from '@playwright/test';

import { e2eDoorHost } from '../fixtures/door-host';

// One entry door (owner, 2026-12-19): every actor enters through the door and its session, never
// the host, names the tenant. Each lane therefore names its actor tenant and seeded actors here.
export function resolveActorHost(testInfo: TestInfo): string {
  const door = e2eDoorHost().toLowerCase();
  const baseURL = testInfo.project.use.baseURL?.toString();
  const host = process.env.C2_ACTOR_HOST?.trim() || (baseURL ? new URL(baseURL).host : door);
  // A retired ida or tenant host only redirects; an actor must use the configured door.
  if (host.toLowerCase() !== door) throw new Error(`C2 actor host must be the door ${door}`);
  return host;
}

export type LaneActor = { email: string; tenantId: string };
export type LaneActors = {
  tenantId: string;
  admin: LaneActor;
  staff: LaneActor;
  member: LaneActor;
};

const actor = (seed: { email: string; tenantId: string }): LaneActor => ({
  email: seed.email,
  tenantId: seed.tenantId,
});

const MK_ACTORS: LaneActors = {
  tenantId: E2E_USERS.MK_ADMIN.tenantId,
  admin: actor(E2E_USERS.MK_ADMIN),
  staff: actor(E2E_USERS.MK_STAFF),
  member: actor(E2E_USERS.MK_MEMBER),
};

const PILOT_ACTORS: LaneActors = {
  tenantId: E2E_USERS.PILOT_MK_ADMIN.tenantId,
  admin: actor(E2E_USERS.PILOT_MK_ADMIN),
  staff: actor(E2E_USERS.PILOT_MK_STAFF),
  member: actor(E2E_USERS.PILOT_MK_MEMBER),
};

/** The tenant a lane's actor session must carry (it replaces the old host-tenant check). */
export function laneActorTenant(testInfo: TestInfo): string {
  if (testInfo.project.name === 'gate-al-sq') return 'tenant_al';
  if (testInfo.project.name === 'pilot-mk') return PILOT_ACTORS.tenantId;
  return MK_ACTORS.tenantId;
}

function explicitActor(emailKey: string, tenantKey: string): LaneActor | null {
  const email = process.env[emailKey]?.trim();
  const tenantId = process.env[tenantKey]?.trim();
  if (!email && !tenantId) return null;
  if (!email || !tenantId) throw new Error(`Set both ${emailKey} and ${tenantKey}, or neither`);
  return { email, tenantId };
}

/**
 * The seeded actors of a lane. `tenant_al` is a dark tenant with no seeded user, so the AL lane
 * needs explicit C2_* actors; it never falls back to another tenant's actor.
 */
export function resolveLaneActors(testInfo: TestInfo): LaneActors {
  const defaults = testInfo.project.name === 'pilot-mk' ? PILOT_ACTORS : MK_ACTORS;
  const admin = explicitActor('C2_ACTOR_EMAIL', 'C2_ACTOR_TENANT_ID');
  const staff = explicitActor('C2_STAFF_EMAIL', 'C2_STAFF_TENANT_ID');
  const member = explicitActor('C2_MEMBER_EMAIL', 'C2_MEMBER_TENANT_ID');
  if (testInfo.project.name === 'gate-al-sq' && !admin) {
    throw new Error(
      'tenant_al has no seeded actor: set C2_ACTOR_EMAIL and C2_ACTOR_TENANT_ID=tenant_al'
    );
  }
  return {
    tenantId: laneActorTenant(testInfo),
    admin: admin ?? defaults.admin,
    staff: staff ?? defaults.staff,
    member: member ?? defaults.member,
  };
}
