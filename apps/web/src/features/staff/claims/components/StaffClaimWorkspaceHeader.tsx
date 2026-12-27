import type { ReactNode } from 'react';
import { ArrowLeft, List } from 'lucide-react';
import { StaffClaimSection } from './staff-claim-section';
import styles from './staff-claim-dossier.module.css';
import type { StaffClaimDossier } from './staff-claim-workspace-view';
import { StaffQueueBackLink } from './staff-queue-back-link';
import { staffQueueReturnPolicy } from './staff-queue-return';

export type StaffClaimSectionLink = Readonly<{
  id: string;
  label: string;
}>;

/**
 * Presentational case identity + section destinations for the mounted staff claim route.
 * Callers decide which sections are permitted and rendered; this header only links to them.
 */
export function StaffClaimWorkspaceHeader({
  back,
  backLabel,
  overview,
  dossier,
  navLabel,
  referenceLabel,
  sections,
  statusLabel,
}: Readonly<{
  /** The queue back-link: the plain queue, plus the queue view this tab opened the claim from. */
  back: Readonly<{ locale: string; claimId: string; role?: string | null }>;
  backLabel: string;
  overview?: ReactNode;
  dossier: StaffClaimDossier;
  navLabel: string;
  referenceLabel: string;
  statusLabel: string;
  sections: readonly StaffClaimSectionLink[];
}>) {
  const facts = (
    <>
      <dl className={styles.summary} data-testid="staff-claim-dossier-summary">
        <div>
          <dt>{dossier.statusTerm}</dt>
          <dd className={styles.status} data-testid="staff-dossier-status">
            {statusLabel}
          </dd>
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
          <ul className={styles.destinations}>
            {sections.map(section => (
              <li className="max-w-full" key={section.id}>
                <a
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
    </>
  );
  return (
    <header className={styles.header} data-testid="staff-claim-workspace-header">
      <div className={styles.identity}>
        <StaffQueueBackLink
          claimId={back.claimId}
          className="inline-flex min-h-11 max-w-full items-center break-words text-sm font-medium text-muted-foreground underline underline-offset-4 motion-safe:transition-colors hover:text-slate-900"
          locale={back.locale}
          policy={staffQueueReturnPolicy(back.role)}
        >
          <ArrowLeft aria-hidden="true" className="me-2 size-4 shrink-0" />
          {backLabel}
        </StaffQueueBackLink>
        <div className={styles.reference}>
          <p
            className={
              overview
                ? 'sr-only'
                : 'text-xs font-semibold uppercase tracking-wide text-muted-foreground'
            }
          >
            {dossier.label}
          </p>
          <h1
            aria-label={`${referenceLabel} ${dossier.reference}`}
            className="font-bold tracking-tight"
            data-testid="staff-claim-workspace-reference"
          >
            {dossier.reference}
          </h1>
        </div>
      </div>
      {overview}
      {overview ? (
        <StaffClaimSection icon={List} label={navLabel}>
          {facts}
        </StaffClaimSection>
      ) : (
        facts
      )}
    </header>
  );
}
