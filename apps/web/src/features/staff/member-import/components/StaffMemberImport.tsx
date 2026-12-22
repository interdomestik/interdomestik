'use client';

import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import { isCardConcealed, statusOf, type State } from '../staff-import-state';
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
  if (isCardConcealed(state)) return scope.read === 'failed' ? t('loadError') : t('refreshing');
  if (!scope.list) return scope.read === 'refused' ? t('result.refused.title') : '';
  if (request && request.kind !== 'verify') return t(WORK[request.kind]);
  if (flow.at === 'done') {
    const statuses = flow.listIds.map(id => text.status(statusOf(state, id)));
    return [t(`result.${flow.kind}.title`), ...new Set(statuses)].join('. ');
  }
  const { note } = flow;
  const shown = note && note !== 'noFile' ? text.note(note) : null;
  const said = shown && [shown.title, shown.text].filter(Boolean).join('. ');
  if (flow.at !== 'attempt' || !flow.attempt.unresolved || flow.proof) return said ?? '';
  // The state of an unresolved submission comes first; the note says what just ended.
  const title = t(`result.${flow.attempt.asked ? 'stillUnknown' : 'unknown'}.title`);
  return said ? `${title}. ${said}` : title;
}

// `visibility` keeps the layout, the native file input and the answer of an open file dialog, and
// hides the content from sight, keyboard and screen readers alike.
const HIDDEN = { visibility: 'hidden' } as const;

/** Assigned preview, self-verification, submission and recovery for one staff member. */
export function StaffMemberImport(): React.JSX.Element {
  const t = useTranslations('sponsors.memberImportStaff');
  const [state, dispatch] = useStaffImport();
  const region = useRef<HTMLDivElement>(null);
  const announcement = useAnnouncement(state);
  const { scope } = state;
  const concealed = isCardConcealed(state);
  const focus = useMemberImportFocus(region, state.focus, FOCUS, concealed);
  const uncertain = scope.list !== null && scope.read === 'failed';
  return (
    <div ref={region} {...focus} className="min-w-0">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
      <div
        className="space-y-8"
        data-testid={scope.list ? 'staff-member-import' : undefined}
        aria-busy={concealed && !uncertain}
      >
        <div className="relative mx-auto w-full min-w-0 max-w-[40rem] space-y-4">
          {uncertain && (
            <RetryCard testId="staff-import-uncertain" title={t('loadError')} dispatch={dispatch} />
          )}
          {concealed && !uncertain && (
            <p aria-hidden="true" className="absolute inset-x-0 top-6 text-center">
              {t('refreshing')}
            </p>
          )}
          <div style={concealed ? HIDDEN : undefined}>
            <StaffImportCard state={state} dispatch={dispatch} />
          </div>
        </div>
        <div style={scope.concealed ? HIDDEN : undefined}>
          <StaffMemberImportHistory state={state} dispatch={dispatch} />
        </div>
      </div>
    </div>
  );
}
