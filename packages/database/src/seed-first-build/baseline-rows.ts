export function freezeSnapshot<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freezeSnapshot(child);
    Object.freeze(value);
  }
  return value;
}

export const baselineRows = freezeSnapshot({
  tenants: [
    {
      id: 'tenant_ks',
      code: 'KS',
      name: 'Interdomestik KS',
      tax_id: null,
      address: null,
      contact: null,
      branding: null,
      currency: 'EUR',
      is_active: true,
      legal_name: 'Interdomestik Sh.p.k Prishtine',
      country_code: 'XK',
      governing_law: 'XK',
      terms_version: null,
    },
    {
      id: 'tenant_mk',
      code: 'MK',
      name: 'Interdomestik MK',
      tax_id: null,
      address: null,
      contact: null,
      branding: null,
      currency: 'MKD',
      is_active: true,
      legal_name: 'Interdomestik DOOEL Skopje',
      country_code: 'MK',
      governing_law: 'MK',
      terms_version: null,
    },
  ],
  crm_loss_reasons: (['tenant_ks', 'tenant_mk'] as const).flatMap(tenantId =>
    (
      [
        ['competitor', 'Competitor'],
        ['no_decision', 'No decision'],
        ['other', 'Other'],
        ['price', 'Price'],
        ['timing', 'Timing'],
      ] as const
    ).map(
      ([code, label]) =>
        ({
          id: `crm04_loss_reason:${tenantId}:${code}`,
          code,
          label,
          branch_id: null,
          tenant_id: tenantId,
          archived_at: null,
          archived_by_id: null,
        }) as const
    )
  ),
  legal_entities: [
    {
      id: 'tenant_ks',
      tax_id: null,
      address: null,
      contact: null,
      currency: 'EUR',
      is_active: true,
      tenant_id: 'tenant_ks',
      legal_name: 'Interdomestik Sh.p.k Prishtine',
      country_code: 'XK',
      governing_law: 'XK',
      terms_version: null,
    },
    {
      id: 'tenant_mk',
      tax_id: null,
      address: null,
      contact: null,
      currency: 'MKD',
      is_active: true,
      tenant_id: 'tenant_mk',
      legal_name: 'Interdomestik DOOEL Skopje',
      country_code: 'MK',
      governing_law: 'MK',
      terms_version: null,
    },
  ],
  marketing_hosts: [
    {
      id: 'tenant_ks:primary-host',
      host: 'ks.interdomestik.com',
      label: 'ks',
      is_active: true,
      tenant_id: 'tenant_ks',
      is_primary: true,
    },
    {
      id: 'tenant_mk:primary-host',
      host: 'mk.interdomestik.com',
      label: 'mk',
      is_active: true,
      tenant_id: 'tenant_mk',
      is_primary: true,
    },
  ],
  default_booking_links: [
    {
      id: 'tenant_ks:default-booking',
      tenant_id: 'tenant_ks',
      legal_entity_id: 'tenant_ks',
      marketing_host_id: 'tenant_ks:primary-host',
      default_booking_tenant_id: 'tenant_ks',
    },
    {
      id: 'tenant_mk:default-booking',
      tenant_id: 'tenant_mk',
      legal_entity_id: 'tenant_mk',
      marketing_host_id: 'tenant_mk:primary-host',
      default_booking_tenant_id: 'tenant_mk',
    },
  ],
  exchange_rate_books: [
    {
      base: 'EUR',
      quote: 'MKD',
      tenant_id: 'tenant_ks',
    },
    {
      base: 'EUR',
      quote: 'MKD',
      tenant_id: 'tenant_mk',
    },
  ],
  membership_sale_kinds: [
    {
      kind: 'individual',
    },
  ],
  membership_sale_channels: [
    {
      kind: 'individual',
      channel: 'bank_transfer',
    },
    {
      kind: 'individual',
      channel: 'cash',
    },
  ],
  legal_document_versions: (
    [
      ['privacy_notice', 'de', 'fc0cebcbb6c8bf9fb2b3564f216b32ad8fc8ae6677496ec41a27b415c494c1d9'],
      ['privacy_notice', 'en', '0af5413567fcc5959dce9c7821d877c4a323454966428dfde290b62243cb6e58'],
      ['privacy_notice', 'mk', 'e82ef5d7497923d4e5f17c7a6eca7d0211e74b1bd011c7ffab5f21555f74d20c'],
      ['privacy_notice', 'sq', '2070f8eadd0dade5d41a096b7ef5fe9c9f83982b7b8fdf8eadb1512e82cdba8c'],
      ['privacy_notice', 'sr', 'b4c934cbdb798cee64c5a0a892ae749db70881bbb674f558801c28b8f7d23988'],
      ['terms', 'de', 'c021062dcb077bdb623783275850f5bce9eb6fd751946809868403eb3dacffff'],
      ['terms', 'en', '3f9bade073ca03021820bf66e1c92bb43d5ec0ab004fe7eb69a15182f49fce68'],
      ['terms', 'mk', 'b60ffc5c5e397d35da9611504c2c6803dce3ebe269d407fe03acba9a7f6294a4'],
      ['terms', 'sq', '05799385a102a0aa2765cf7ba20d05b99e94b8e1826e9776ff9c2cd4635f4529'],
      ['terms', 'sr', '6e01904429d454bd5980ac86c83a150108cfac738a06b84af41c31cc0c2fadd6'],
    ] as const
  ).map(
    ([kind, locale, textSha256]) =>
      ({
        kind,
        locale,
        version: 'v2026_11_pilot_draft_1',
        text_sha256: textSha256,
        review_status: 'legal_review_pending',
      }) as const
  ),
} as const);
