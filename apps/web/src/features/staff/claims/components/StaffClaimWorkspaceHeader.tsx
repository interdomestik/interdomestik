import Link from 'next/link';

import styles from './staff-claim-dossier.module.css';
import type { StaffClaimDossier } from './staff-claim-workspace-view';

export type StaffClaimSectionLink = Readonly<{
  id: string;
  label: string;
}>;

/**
 * Presentational case identity + section destinations for the mounted staff claim route.
 * Callers decide which sections are permitted and rendered; this header only links to them.
 */
export function StaffClaimWorkspaceHeader({
  backHref,
  backLabel,
  dossier,
  navLabel,
  referenceLabel,
  sections,
  statusLabel,
}: Readonly<{
  backHref: string;
  backLabel: string;
  dossier: StaffClaimDossier;
  navLabel: string;
  referenceLabel: string;
  statusLabel: string;
  sections: readonly StaffClaimSectionLink[];
}>) {
  return (
    <header className="space-y-4" data-testid="staff-claim-workspace-header">
      <div className={styles.identity}>
        <Link
          className="inline-flex min-h-11 max-w-full items-center break-words text-sm font-medium text-muted-foreground underline underline-offset-4 motion-safe:transition-colors hover:text-slate-900"
          data-testid="staff-claim-workspace-back"
          href={backHref}
        >
          {backLabel}
        </Link>
        <div className={styles.reference}>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {dossier.label}
          </p>
          <h1
            aria-label={`${referenceLabel} ${dossier.reference}`}
            className="break-words text-3xl font-bold tracking-tight"
            data-testid="staff-claim-workspace-reference"
          >
            {dossier.reference}
          </h1>
        </div>
      </div>
      <dl className={styles.summary} data-testid="staff-claim-dossier-summary">
        <div>
          <dt>{dossier.statusTerm}</dt>
          <dd>{statusLabel}</dd>
        </div>
        {dossier.facts.map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {sections.length ? (
        <nav aria-label={navLabel} data-testid="staff-claim-workspace-nav">
          <ul className="flex flex-wrap gap-2">
            {sections.map(section => (
              <li className="max-w-full" key={section.id}>
                <a
                  className="inline-flex min-h-11 max-w-full items-center break-words rounded-md border bg-white px-3 py-2 text-sm font-medium text-slate-900 motion-safe:transition-colors hover:bg-slate-50"
                  data-section={section.id}
                  data-testid="staff-claim-workspace-nav-link"
                  href={`#${section.id}`}
                >
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
