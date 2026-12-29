const commonTime = '2026-01-01 00:00:00+00';
export const uuid = 'd54f6901-da46-4bed-8b4a-ac2d3d774ab8';
const otherUuid = '72ef49c3-a564-4f5c-9bbb-987fcd3ba8bc';
function fixtureRow(projection: Record<string, string>, times = [commonTime], ids: string[] = []) {
  return { projection, times, ids, valid_time: true };
}

export const defaultRows: Record<string, ReturnType<typeof fixtureRow>[]> = {
  tenants: [
    fixtureRow({ id: 'tenant_ks', code: 'KS' }, [commonTime, commonTime]),
    fixtureRow({ id: 'tenant_mk', code: 'MK' }, [commonTime, commonTime]),
  ],
  default_booking_links: [fixtureRow({ id: 'ks_booking', legal_entity_id: 'tenant_ks' })],
  marketing_hosts: [fixtureRow({ id: 'ks_host', host: 'ks.example.test' })],
  exchange_rate_books: [
    fixtureRow({ tenant_id: 'tenant_ks' }, [], [uuid]),
    fixtureRow({ tenant_id: 'tenant_mk' }, [], [otherUuid]),
  ],
};
