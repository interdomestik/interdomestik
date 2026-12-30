import { baselineRows, freezeSnapshot } from './baseline-rows';
import { privacyMapLinkRows, privacyMapRows } from './privacy-baseline-rows';

export type PinnedTable = Readonly<{
  relkind: string;
  key: readonly string[];
  timestamps: readonly string[];
  uuids: readonly string[];
  rows: readonly unknown[] | 'PENDING_FRESH_SCRATCH';
}>;

export type BaselineSnapshot = Readonly<{
  fingerprints: Readonly<Record<string, string>>;
  tables: Readonly<Record<string, PinnedTable>>;
}>;

export const firstBuildBaseline: BaselineSnapshot = freezeSnapshot({
  fingerprints: {
    // PostgreSQL 16: stock CI cluster without the Supabase API roles.
    '16': 'd45e6fdaad6e972c1caca926736dbb6cfb244911039d23776d92e6351b11d0fa',
    // PostgreSQL 17 staging shape before migration: auth with an empty auth.users stub,
    // extensions with btree_gist, and public owned by pg_database_owner. NOLOGIN API roles
    // anon, authenticated, and service_role have public USAGE and the writer's default table
    // and sequence grants. Only service_role has BYPASSRLS. The writer has auth/extension
    // USAGE and auth.users SELECT, and its database-specific path is "$user", public, extensions.
    '17': '7b2ae9f9dcbb4fa31548362f90c7c0737e49842674a4163902f77203a8a68f08',
  },
  tables: {
    privacy_map_links: {
      relkind: 'r',
      key: ['table_name', 'column_name', 'parent_table'],
      timestamps: [],
      uuids: [],
      rows: privacyMapLinkRows,
    },
    privacy_map: {
      relkind: 'r',
      key: ['table_name'],
      timestamps: [],
      uuids: [],
      rows: privacyMapRows,
    },
    tenants: {
      relkind: 'r',
      key: ['id'],
      timestamps: ['created_at', 'updated_at'],
      uuids: [],
      rows: baselineRows.tenants,
    },
    crm_loss_reasons: {
      relkind: 'r',
      key: ['id'],
      timestamps: ['created_at', 'updated_at'],
      uuids: [],
      rows: baselineRows.crm_loss_reasons,
    },
    legal_entities: {
      relkind: 'r',
      key: ['id'],
      timestamps: ['created_at', 'updated_at'],
      uuids: [],
      rows: baselineRows.legal_entities,
    },
    marketing_hosts: {
      relkind: 'r',
      key: ['id'],
      timestamps: ['created_at', 'updated_at'],
      uuids: [],
      rows: baselineRows.marketing_hosts,
    },
    default_booking_links: {
      relkind: 'r',
      key: ['id'],
      timestamps: ['created_at', 'updated_at'],
      uuids: [],
      rows: baselineRows.default_booking_links,
    },
    exchange_rate_books: {
      relkind: 'r',
      key: ['tenant_id', 'base', 'quote'],
      timestamps: [],
      uuids: ['id'],
      rows: baselineRows.exchange_rate_books,
    },
    membership_sale_kinds: {
      relkind: 'r',
      key: ['kind'],
      timestamps: [],
      uuids: [],
      rows: baselineRows.membership_sale_kinds,
    },
    membership_sale_channels: {
      relkind: 'r',
      key: ['kind', 'channel'],
      timestamps: [],
      uuids: ['id'],
      rows: baselineRows.membership_sale_channels,
    },
    legal_document_versions: {
      relkind: 'r',
      key: ['kind', 'version', 'locale', 'text_sha256'],
      timestamps: ['created_at'],
      uuids: [],
      rows: baselineRows.legal_document_versions,
    },
  },
});
