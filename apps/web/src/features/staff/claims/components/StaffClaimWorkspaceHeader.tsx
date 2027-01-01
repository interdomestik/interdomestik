import Link from 'next/link';
import { SECTION_MESSAGES } from './staff-claim-workspace-view';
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
  branchHome,
  caseTitle,
  collapseIndex = false,
  dossier,
  navLabel,
  handoffsLabel,
  lateLabel,
  referenceLabel,
  sections,
  statusLabel,
}: Readonly<{
  /** The queue back-link: the plain queue, plus the queue view this tab opened the claim from. */
  back: Readonly<{ locale: string; claimId: string; role?: string | null }>;
  backLabel: string;
  branchHome?: Readonly<{ href: string; label: string }>;
  caseTitle?: string;
  collapseIndex?: boolean;
  dossier: StaffClaimDossier;
  navLabel: string;
  handoffsLabel?: string;
  lateLabel?: string;
  referenceLabel: string;
  statusLabel: string;
  sections: readonly StaffClaimSectionLink[];
}>) {
  const messages = sections.find(section => section.id === SECTION_MESSAGES);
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
        <div className="flex min-w-0 max-w-full flex-wrap gap-x-4">
          <StaffQueueBackLink
            claimId={back.claimId}
            className="inline-flex min-h-11 max-w-full items-center break-words text-sm font-medium text-primary underline underline-offset-4"
            locale={back.locale}
            policy={staffQueueReturnPolicy(back.role)}
            role={back.role}
            handoffsLabel={handoffsLabel}
          >
            {backLabel}
          </StaffQueueBackLink>
          {lateLabel && (
            <Link
              href={`/${back.locale}/staff/claims?view=late`}
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
              data-testid="staff-claim-late-link"
            >
              {lateLabel}
            </Link>
          )}
          {branchHome && (
            <Link
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
              href={branchHome.href}
            >
              {branchHome.label}
            </Link>
          )}
        </div>
        <div className={styles.reference}>
          <p
            className={
              collapseIndex
                ? 'sr-only'
                : 'text-xs font-semibold uppercase tracking-wide text-muted-foreground'
            }
          >
            {dossier.label}
          </p>
          {caseTitle ? (
            <>
              <h1
                className="font-bold tracking-tight"
                aria-describedby="staff-case-reference-label"
              >
                {caseTitle}
              </h1>
              <p
                className="text-sm text-muted-foreground"
                data-testid="staff-claim-workspace-reference"
                aria-hidden="true"
              >
                {dossier.reference}
              </p>
              <span
                id="staff-case-reference-label"
                hidden
              >{`${referenceLabel} ${dossier.reference}`}</span>
            </>
          ) : (
            <h1 className="font-bold tracking-tight" data-testid="staff-claim-workspace-reference">
              {dossier.reference}
            </h1>
          )}
        </div>
      </div>
      {collapseIndex && messages && (
        <div className={styles.shortcuts}>
          <a
            href={`#${messages.id}`}
            data-claim-row-jump="section"
            data-testid="staff-claim-messages-entry"
          >
            {messages.label}
          </a>
        </div>
      )}
      {collapseIndex ? (
        <div className={`${styles.index} sr-only focus-within:not-sr-only`}>{facts}</div>
      ) : (
        facts
      )}
    </header>
  );
}
