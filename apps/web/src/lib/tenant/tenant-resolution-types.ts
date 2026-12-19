import type { TenantId } from './tenant-host-aliases';

export type TenantResolutionSource =
  'cookie' | 'header' | 'query' | 'default_public' | 'front_door';

export type TenantResolutionResult =
  | {
      kind: 'tenant';
      tenantId: TenantId;
      source: Exclude<TenantResolutionSource, 'front_door'>;
    }
  | {
      kind: 'public';
      tenantId: null;
      source: 'front_door';
    };
