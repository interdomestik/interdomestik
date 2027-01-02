import { FileText, Landmark } from 'lucide-react';
import type { ReactNode } from 'react';
import { StaffClaimSection } from './staff-claim-section';
import type { StaffClaimSectionLink } from './StaffClaimWorkspaceHeader';
import {
  SECTION_CASE_BASIS,
  SECTION_DOCUMENTS,
  SECTION_HANDLING,
  SECTION_PROCEDURE,
  SECTION_REQUESTS,
} from './staff-claim-workspace-view';

export type RegisterPresentation = Readonly<{
  basisLabel: string;
  errorLabel: string;
  procedureLabel: string;
  statusLabel: string;
  status: string;
  links: readonly StaffClaimSectionLink[];
  reference: Readonly<{ label: string; value: string }>;
}>;

export function StaffClaimRegisterSections({
  presentation: { basisLabel, errorLabel, procedureLabel, statusLabel, status, links, reference },
  fields,
  authorities,
  children,
}: Readonly<{
  presentation: RegisterPresentation;
  fields: ReactNode;
  authorities?: ReactNode;
  children?: ReactNode;
}>) {
  const evidence = links.find(link => link.id === SECTION_DOCUMENTS);
  const actions = links.filter(
    link => link.id === SECTION_HANDLING || link.id === SECTION_REQUESTS
  );
  const procedure = (
    <section
      id={SECTION_PROCEDURE}
      aria-labelledby={`${SECTION_PROCEDURE}-title`}
      data-claim-row-placeholder={children === undefined ? '' : undefined}
    >
      <h2 id={`${SECTION_PROCEDURE}-title`}>{procedureLabel}</h2>
      <dl>
        <div>
          <dt>{statusLabel}</dt>
          <dd>{status}</dd>
        </div>
      </dl>
      <ul>
        {actions.map(action => (
          <li key={action.id}>
            <a href={`#${action.id}`}>{action.label}</a>
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
  const record = (
    <>
      <StaffClaimSection icon={FileText} label={basisLabel} childErrorLabel={errorLabel}>
        <section id={SECTION_CASE_BASIS} aria-labelledby={`${SECTION_CASE_BASIS}-title`}>
          <h2 id={`${SECTION_CASE_BASIS}-title`}>{basisLabel}</h2>
          {fields}
          {evidence && <a href={`#${evidence.id}`}>{evidence.label}</a>}
        </section>
      </StaffClaimSection>
      {authorities}
    </>
  );

  return (
    <StaffClaimSection icon={Landmark} label={procedureLabel} childErrorLabel={errorLabel}>
      <div
        className="sticky top-24 z-10 mb-3 flex flex-wrap gap-x-2 rounded-md border bg-card px-2 py-1 text-sm [overflow-wrap:anywhere]"
        data-testid="staff-register-reference"
      >
        <span>{reference.label}</span>
        <strong className="min-w-0">{reference.value}</strong>
      </div>
      {procedure}
      <div className="mt-3 space-y-3">{record}</div>
    </StaffClaimSection>
  );
}
