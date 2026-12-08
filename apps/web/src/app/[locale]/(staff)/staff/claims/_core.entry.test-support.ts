import enCatalog from '@/messages/en/agent-claims.json';
import mkCatalog from '@/messages/mk/agent-claims.json';
import sqCatalog from '@/messages/sq/agent-claims.json';
import srCatalog from '@/messages/sr/agent-claims.json';

export function translateStaffQueueTestMessage(
  locale: string,
  namespace: string | undefined,
  key: string,
  values?: Record<string, string | number>
): string {
  if (namespace === 'claims-tracking.status') {
    const status = {
      en: {
        submitted: 'Submitted',
        verification: 'Verification',
        evaluation: 'Evaluation',
        negotiation: 'Negotiation',
        court: 'Court',
      },
      sq: {
        submitted: 'Dorëzuar',
        verification: 'Verifikim',
        evaluation: 'Vlerësim',
        negotiation: 'Negociim',
        court: 'Gjykatë',
      },
    };
    return (
      (status[locale as keyof typeof status] as Record<string, string> | undefined)?.[key] ?? key
    );
  }
  if (key === 'staff_queue.results_count') {
    const count = values?.count ?? 0;
    const singular = locale === 'sq' ? 'rast' : 'claim';
    const plural = locale === 'sq' ? 'raste' : 'claims';
    const unit = count === 1 ? singular : plural;
    return `${count} ${unit}`;
  }
  const catalogs = { en: enCatalog, mk: mkCatalog, sq: sqCatalog, sr: srCatalog };
  const catalog = catalogs[locale as keyof typeof catalogs];
  const value = key
    .split('.')
    .reduce<unknown>(
      (current, part) =>
        current && typeof current === 'object'
          ? (current as Record<string, unknown>)[part]
          : undefined,
      catalog?.['agent-claims'].claims
    );
  return typeof value === 'string'
    ? value.replace(/\{(\w+)\}/g, (_, field: string) => String(values?.[field] ?? ''))
    : key;
}
