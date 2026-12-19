// Tenants are data, session and RLS scopes. Since the one entry door (owner, 2026-12-19) no host
// names a tenant: the former ks./mk./al./pilot. hosts only redirect to the door (door-host.ts).
export type TenantId = 'tenant_mk' | 'tenant_ks' | 'tenant_al' | 'pilot-mk';
