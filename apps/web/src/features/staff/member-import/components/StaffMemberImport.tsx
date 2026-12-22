'use client';

import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import { statusOf, type State } from '../staff-import-state';
import { useStaffImport } from '../use-staff-import';
import { RetryCard, StaffImportCard, WORK } from './StaffImportCard';
import { StaffMemberImportHistory } from './StaffMemberImportHistory';
import { useMemberImportFocus } from '@/components/membership/use-member-import-focus';
import { useStaffImportText } from './use-staff-import-text';

const FOCUS: Record<State['focus']['to'], string> = {
  card: '[data-card-heading]',
  file: '[data-import-file]',
  retry: '[data-import-retry]',
};

/** The one message of the live region. Results of the user's action are also read by the focus. */
function useAnnouncement(state: State): string {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const { flow, request, scope } = state;
  if (!scope.list) {
    if (scope.read === 'refused') return t('result.refused.title');
    // The first loading of the page needs no message; a return to it does.
    if (state.epochNo === 0) return '';
    return t(scope.read === 'failed' ? 'loadError' : 'refreshing');
  }
  if (request) return t(WORK[request.kind]);
  if (flow.at === 'done') {
    const statuses = flow.listIds.map(id => text.status(statusOf(state, id)));
    return [t(`result.${flow.kind}.title`), ...new Set(statuses)].join('. ');
  }
  // The heading of a checked file has the focus and says it.
  if (flow.at === 'checked') return '';
  const { note } = flow;
  const shown = note && note !== 'noFile' ? text.note(note) : null;
  const said = shown && [shown.title, shown.text].filter(Boolean).join('. ');
  if (flow.at !== 'attempt' || flow.proof) return said ?? '';
  // The state of an unresolved submission comes first; the note says what just ended.
  const title = t(`result.${flow.attempt.checked ? 'stillUnknown' : 'unknown'}.title`);
  return said ? `${title}. ${said}` : title;
}

/** Assigned preview, self-verification, submission and recovery for one staff member. */
export function StaffMemberImport(): React.JSX.Element {
  const t = useTranslations('sponsors.memberImportStaff');
  const [state, dispatch] = useStaffImport();
  const region = useRef<HTMLDivElement>(null);
  const announcement = useAnnouncement(state);
  const { epochNo, scope } = state;
  const focus = useMemberImportFocus(region, state.focus, FOCUS);
  const uncertain = scope.list !== null && scope.read === 'failed';
  return (
    <div ref={region} {...focus} className="min-w-0">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
      <div
        className="space-y-8"
        data-testid={scope.list ? 'staff-member-import' : undefined}
        aria-busy={!scope.list && scope.read === 'loading'}
      >
        <div className="mx-auto w-full min-w-0 max-w-[40rem] space-y-4">
          {uncertain && (
            <RetryCard testId="staff-import-uncertain" title={t('loadError')} dispatch={dispatch} />
          )}
          {/* Another epoch is another card: no tick, file field or open warning comes with it. */}
          <StaffImportCard key={epochNo} state={state} dispatch={dispatch} />
        </div>
        <StaffMemberImportHistory state={state} dispatch={dispatch} />
      </div>
    </div>
  );
}
