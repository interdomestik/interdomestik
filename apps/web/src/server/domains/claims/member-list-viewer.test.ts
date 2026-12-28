import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memberListViewer } from './member-list-viewer';

describe('memberListViewer', () => {
  beforeEach(() => {
    vi.stubEnv('BETTER_AUTH_SECRET', 'fixture-member-viewer-key');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns a stable opaque viewer for one tenant and member', () => {
    const member = { tenantId: 'tenant-a', id: 'member-a' };
    const viewer = memberListViewer(member);
    expect(viewer).toMatch(/^[0-9a-f]{24}$/);
    expect(memberListViewer({ ...member })).toBe(viewer);
    expect(memberListViewer({ ...member, id: 'member-b' })).not.toBe(viewer);
    expect(memberListViewer({ ...member, tenantId: 'tenant-b' })).not.toBe(viewer);
  });

  it('distinguishes IDs that would collide when joined with a separator', () => {
    expect(memberListViewer({ tenantId: 'tenant:west', id: 'member' })).not.toBe(
      memberListViewer({ tenantId: 'tenant', id: 'west:member' })
    );
  });

  it.each([{ tenantId: 'tenant-a' }, { id: 'member-a' }])('throws without both IDs: %j', user => {
    expect(() => memberListViewer(user)).toThrow('Missing member list viewer inputs');
  });

  it('throws without the configured secret', () => {
    vi.stubEnv('BETTER_AUTH_SECRET', undefined);
    expect(() => memberListViewer({ tenantId: 'tenant-a', id: 'member-a' })).toThrow(
      'Missing member list viewer inputs'
    );
  });
});
