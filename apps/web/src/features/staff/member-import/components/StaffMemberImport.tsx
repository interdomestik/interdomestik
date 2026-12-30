'use client';

import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import { Check } from 'lucide-react';
import { statusOf, type Note, type Owed, type State } from '../staff-import-state';
import { useStaffImport } from '../use-staff-import';
import { StaffImportCard, WORK } from './StaffImportCard';
import { StaffMemberImportHistory } from './StaffMemberImportHistory';
import { ImportStatusCard } from '@/components/membership/member-import-card';
import { ImportRetryCard } from '@/components/membership/member-import-retry-card';
import { useMemberImportFocus } from '@/components/membership/use-member-import-focus';
import { useMemberImportOpening } from '@/components/membership/use-member-import-opening';
import { useStaffImportText } from './use-staff-import-text';

const FOCUS: Record<State['focus']['to'], string> = {
  card: '[data-card-heading]',
  file: '[data-import-file]',
  retry: '[data-import-retry]',
};

const STEPS = ['choose', 'check', 'send'] as const;

function ImportSteps({ state }: Readonly<{ state: State }>) {
  const t = useTranslations('sponsors.memberImportStaff.steps');
  const { flow, owed, request } = state;
  let current = 0;
  if (flow.at === 'done' || flow.at === 'checked' || owed) {
    current = 2;
  } else if (
    flow.at === 'blocked' ||
    request?.kind === 'check' ||
    (flow.at === 'choose' && flow.draft.file)
  ) {
    current = 1;
  }
  return (
    <ol className="grid grid-cols-3 gap-2 text-xs">
      {STEPS.map((step, index) => (
        <li
          key={step}
          aria-current={index === current ? 'step' : undefined}
          className="grid min-w-0 gap-1 [overflow-wrap:anywhere]"
        >
          <span
            aria-hidden="true"
            className={`flex h-2 items-center justify-center rounded-full ${
              index <= current ? 'bg-primary text-primary-foreground' : 'bg-muted'
            }`}
          >
            {index < current && <Check className="size-2" />}
          </span>
          {t(step)}
        </li>
      ))}
    </ol>
  );
}

/** While there is no history to show. */
function useReadMessage({ scope, epochNo }: State): string {
  const t = useTranslations('sponsors.memberImportStaff');
  if (scope.read === 'refused') return t('result.refused.title');
  // The first loading of the page needs no message; a return to it does.
  if (epochNo === 0) return '';
  return t(scope.read === 'failed' ? 'loadError' : 'refreshing');
}

function useNoteMessage(note: Note | null): string {
  const text = useStaffImportText();
  const shown = note && note !== 'noFile' ? text.note(note) : null;
  return shown ? [shown.title, shown.text].filter(Boolean).join('. ') : '';
}

function useOwedMessage(owed: Owed | null): string {
  const t = useTranslations('sponsors.memberImportStaff');
  const said = useNoteMessage(owed?.note ?? null);
  if (!owed || owed.proof) return said;
  // The state of an unresolved submission comes first; the note says what just ended.
  const title = t(`result.${owed.checked ? 'stillUnknown' : 'unknown'}.title`);
  return said ? `${title}. ${said}` : title;
}

/** The one message of the live region. Results of the user's action are also read by the focus. */
function useAnnouncement(state: State): string {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const { flow, request, scope, owed } = state;
  const read = useReadMessage(state);
  const open = useOwedMessage(owed);
  const note = useNoteMessage(flow.at === 'choose' || flow.at === 'blocked' ? flow.note : null);
  if (!scope.lists) return read;
  if (request) return t(WORK[request.kind]);
  if (owed) return open;
  if (flow.at === 'done') {
    const statuses = flow.listIds.map(id => text.status(statusOf(state, id)));
    return [t(`result.${flow.kind}.title`), ...new Set(statuses)].join('. ');
  }
  // The heading of a checked file has the focus and says it.
  return note;
}

/** One opening of the screen. */
function Opened({ expected }: Readonly<{ expected: string }>): React.JSX.Element {
  const t = useTranslations('sponsors.memberImportStaff');
  const { state, act: dispatch, asking, notice, over } = useStaffImport(expected);
  const region = useRef<HTMLDivElement>(null);
  const announcement = useAnnouncement(state);
  const { epochNo, scope } = state;
  const focus = useMemberImportFocus(region, state.focus, FOCUS);
  const uncertain = scope.lists !== null && scope.read === 'failed';
  return (
    <div ref={region} {...focus} className="min-w-0">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {notice ? t('loadError') : announcement}
      </p>
      <div
        className="space-y-8"
        data-testid={scope.lists ? 'staff-member-import' : undefined}
        aria-busy={!scope.lists && scope.read === 'loading'}
      >
        <div className="w-full min-w-0 max-w-[40rem] space-y-4">
          {notice && (
            <ImportRetryCard testId="staff-import-account-notice" title={t('loadError')} beside />
          )}
          {uncertain && (
            <ImportRetryCard
              testId="staff-import-uncertain"
              title={t('loadError')}
              beside
              asking={asking}
              onRetry={() => dispatch({ type: 'retry' })}
            />
          )}
          {/* Another epoch is another card: no tick, file field or open warning comes with it. */}
          {scope.lists?.entities.length ? <ImportSteps state={state} /> : null}
          <StaffImportCard
            key={epochNo}
            state={state}
            dispatch={dispatch}
            asking={asking}
            over={over}
          />
        </div>
        <StaffMemberImportHistory state={state} dispatch={dispatch} asking={asking} />
      </div>
    </div>
  );
}

/** Assigned preview, self-verification, submission and recovery for one staff member. */
export function StaffMemberImport({ expected }: Readonly<{ expected: string }>): React.JSX.Element {
  const t = useTranslations('sponsors.memberImportStaff');
  const opening = useMemberImportOpening();
  if (opening !== null) return <Opened key={opening} expected={expected} />;
  return (
    <div className="w-full min-w-0 max-w-[40rem]" aria-busy>
      <ImportStatusCard testId="staff-import-loading" look="waiting" title={t('loading')} />
    </div>
  );
}
