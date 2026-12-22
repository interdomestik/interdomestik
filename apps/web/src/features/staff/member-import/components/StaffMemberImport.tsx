'use client';

import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { useStaffImportFlow } from '../use-staff-import-flow';
import { useStaffImports } from '../use-staff-imports';
import { ResultPanel } from './StaffImportOutcome';
import { EligibleSummary, FormatDiagnostics } from './StaffImportPreview';
import { SelectionForm } from './StaffImportSelection';
import { StaffMemberImportHistory } from './StaffMemberImportHistory';

/** A failed or refused scope read. After a failed retry the control gets the focus it lost. */
function ScopeAlert({
  testId,
  text,
  focus = false,
  onRetry,
}: Readonly<{ testId: string; text: string; focus?: boolean; onRetry: () => void }>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const retry = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focus) retry.current?.focus();
  }, [focus]);
  return (
    <div role="alert" data-testid={testId} className="space-y-3 text-sm">
      <p>{text}</p>
      <Button ref={retry} type="button" variant="outline" onClick={onRetry}>
        {t('retry')}
      </Button>
    </div>
  );
}

/** Assigned preview, self-verification, submission and recovery for one staff member. */
export function StaffMemberImport(): React.JSX.Element {
  const t = useTranslations('sponsors.memberImportStaff');
  const { scope, retried, refresh, retry } = useStaffImports();
  const flow = useStaffImportFlow(scope, refresh);
  const { phase, completed } = flow;

  if (scope.state === 'loading') {
    return (
      <output data-testid="staff-import-loading" className="block text-sm">
        {t('loading')}
      </output>
    );
  }
  if (!('data' in scope)) {
    return (
      <ScopeAlert
        testId={`staff-import-${scope.state}`}
        text={scope.state === 'refused' ? t('result.refused.title') : t('loadError')}
        focus={retried}
        onRetry={retry}
      />
    );
  }

  return (
    <div className="max-w-3xl min-w-0 space-y-6" data-testid="staff-member-import">
      {flow.entities.length === 0 ? (
        <p data-testid="staff-import-no-assignment" className="text-sm">
          {t('noAssignment')}
        </p>
      ) : (
        <SelectionForm
          entities={flow.entities}
          correctable={flow.corrections}
          chosen={flow.chosen}
          predecessor={flow.predecessor}
          locked={phase.kind === 'busy' && phase.work !== 'checking'}
          canCheck={flow.canCheck}
          busy={phase.kind === 'busy'}
          onEntity={flow.chooseEntity}
          onFile={flow.chooseFile}
          onPredecessor={flow.choosePredecessor}
          onCheck={flow.check}
        />
      )}

      {phase.kind === 'busy' && (
        <output data-testid="staff-import-pending" className="block text-sm">
          {t(phase.work)}
        </output>
      )}
      {phase.kind === 'noFile' && (
        <p role="alert" data-testid="staff-import-no-file" className="text-sm text-destructive">
          {t('noFile')}
        </p>
      )}
      {phase.kind === 'format' && (
        <FormatDiagnostics preview={phase.preview} focusRequest={completed} />
      )}
      {phase.kind === 'eligible' && (
        <EligibleSummary
          key={phase.ready.proof}
          ready={phase.ready}
          focusRequest={completed}
          canConfirm={scope.state === 'ready'}
          onSubmit={() => flow.submit(phase.attempt, phase.ready)}
        />
      )}
      {phase.kind === 'result' && (
        <ResultPanel
          phase={phase}
          focusRequest={completed}
          onCheck={flow.checkOutcome}
          onRenew={flow.renew}
        />
      )}

      {scope.state === 'uncertain' && (
        <ScopeAlert
          testId="staff-import-uncertain"
          text={t('loadError')}
          onRetry={() => void refresh(scope.page)}
        />
      )}
      {scope.state === 'refreshing' && (
        <output className="block text-sm">{t('history.refreshing')}</output>
      )}
      <StaffMemberImportHistory
        data={scope.data}
        page={scope.page}
        busy={scope.state === 'refreshing'}
        onPage={next => void refresh(next)}
      />
    </div>
  );
}
