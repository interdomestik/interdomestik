'use client';

import {
  PRIOR_PAID_CSV_HEADER,
  PRIOR_PAID_PREVIEW_VERSION,
} from '@interdomestik/domain-membership-billing/member-import/prior-paid-format';
import { Button, Label } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, useLayoutEffect, useRef, type Dispatch } from 'react';
import type { Event, Flow, State } from '../staff-import-state';
import { Facts, ImportNotice, ImportStatusCard } from '@/components/membership/member-import-card';
import { MemberImportDetails } from '@/components/membership/member-import-details';
import { MemberImportFileField } from '@/components/membership/member-import-file-field';
import { useStaffImportText } from './use-staff-import-text';

const FIELDS = [
  'first_name',
  'last_name',
  'email',
  'phone',
  'preferred_language',
  'source',
  'company_agreement_reference',
  'start_date',
  'paid_through_date',
  'payment_reference',
] as const;

/** Entity, file and, for a correction, the returned list it replaces. */
export function ChooseCard({
  state,
  flow,
  dispatch,
  asking,
}: Readonly<{
  state: State;
  flow: Extract<Flow, { at: 'choose' }>;
  dispatch: Dispatch<Event>;
  asking: boolean;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const template = useTranslations('sponsors.memberImportTemplate');
  const text = useStaffImportText();
  const entityId = useId();
  const orderId = useId();
  const fileId = useId();
  const { draft, note } = flow;
  const picker = useRef<HTMLInputElement>(null);
  // What the card selects now: the session, the entity and the returned list of a correction.
  const selection = useRef({ viewer: state.viewer, entity: '', corrects: null as string | null });
  useLayoutEffect(() => {
    const corrects = draft.predecessor?.listId ?? null;
    selection.current = { viewer: state.viewer, entity: draft.entity, corrects };
  });
  // Closing the file dialog is a return, which replaces this card before the browser reports the file.
  // React no longer hears the replaced field, so the field reports by itself. What the dialog was
  // opened for is fixed when it opens and comes with the file; nothing is read when the file arrives.
  useLayoutEffect(() => {
    const input = picker.current;
    if (!input) return;
    let openedFor: typeof selection.current | null = null;
    input.addEventListener('click', () => {
      openedFor = selection.current;
    });
    input.addEventListener('cancel', () => {
      openedFor = null;
    });
    input.addEventListener('change', () => {
      // A file that is dropped on the field has no dialog: it is for the selection of that moment.
      const chosenFor = openedFor ?? selection.current;
      openedFor = null;
      dispatch({ type: 'chooseFile', file: input.files?.[0] ?? null, ...chosenFor });
    });
  }, [dispatch]);
  // The browser keeps its own file. It follows the reducer: whenever the form changes and holds no
  // file, the field is emptied too, also when a file was dropped or not taken.
  useLayoutEffect(() => {
    if (!draft.file && picker.current?.value) picker.current.value = '';
  }, [flow, draft.file]);
  const entities = state.scope.lists?.entities ?? [];
  const chosen = draft.entity;
  const chosenName = entities.find(entity => entity.id === chosen)?.name ?? '';
  const missing = note === 'noFile';
  const shown = note && note !== 'noFile' ? text.note(note) : null;
  // One entity, or the entity of the returned list, is a fact and not a choice.
  const fixed = entities.length === 1 || draft.predecessor !== null;
  const facts = [
    ...(fixed ? [{ label: t('entity'), value: chosenName }] : []),
    ...(draft.predecessor
      ? [{ label: t('correction'), value: text.returned(draft.predecessor) }]
      : []),
  ];
  const check = (
    <Button
      type="submit"
      className="w-full"
      data-testid="staff-import-check"
      disabled={asking || state.scope.read !== 'ready' || !chosen}
    >
      {t('check')}
    </Button>
  );
  return (
    <ImportStatusCard
      testId="staff-import-choose"
      illustrated
      title={t('choose.title')}
      text={
        shown && (
          <ImportNotice testId={`staff-import-${shown.title ? 'result' : 'note'}-${note}`}>
            {shown.title && <p className="font-semibold">{shown.title}</p>}
            <p>{shown.text}</p>
          </ImportNotice>
        )
      }
    >
      <form
        className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5"
        onSubmit={event => {
          event.preventDefault();
          dispatch({ type: 'check', of: flow.draft.file, copy: null });
        }}
      >
        {facts.length > 0 && <Facts items={facts} />}
        {draft.predecessor && (
          <div className="grid gap-3">
            <p>{t('rejectedHelp')}</p>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              data-testid="staff-import-cancel-correction"
              onClick={() => dispatch({ type: 'cancelCorrection' })}
            >
              {t('cancelCorrection')}
            </Button>
          </div>
        )}
        {!fixed && (
          <div className="grid gap-2">
            <Label htmlFor={entityId}>{t('entity')}</Label>
            <select
              id={entityId}
              className="w-full border border-input bg-card px-3.5 py-2"
              value={chosen}
              required
              aria-describedby={orderId}
              onChange={event => dispatch({ type: 'chooseEntity', entity: event.target.value })}
            >
              <option value="" />
              {entities.map(entity => (
                <option key={entity.id} value={entity.id}>
                  {entity.name}
                </option>
              ))}
            </select>
            <p id={orderId} className="type-small">
              {t('entityFirst')}
            </p>
          </div>
        )}
        <MemberImportFileField
          ref={picker}
          id={fileId}
          label={t('file')}
          help={t('fileHelp')}
          fileName={draft.file?.name ?? null}
          error={missing ? t('noFile') : undefined}
          chosenTestId="staff-import-chosen-file"
          errorTestId="staff-import-no-file"
          data-import-file=""
          // A file is chosen for an entity, so there is none to choose before one is set.
          disabled={!chosen}
          aria-describedby={fixed ? undefined : orderId}
        />
        {draft.file && check}
        <MemberImportDetails title={t('templateFields')} testId="staff-import-template">
          <p className="font-medium">{template('title', { version: 1 })}</p>
          <p className="text-muted-foreground">
            {FIELDS.map(field => template(`fields.${field}`)).join(' · ')}
          </p>
          <p className="mt-3 font-medium">
            {template('title', { version: PRIOR_PAID_PREVIEW_VERSION })}
          </p>
          <p
            className="text-muted-foreground [overflow-wrap:anywhere]"
            data-testid="staff-import-nine-header"
          >
            {PRIOR_PAID_CSV_HEADER.split(',').join(' · ')}
          </p>
          {!draft.file && <div className="mt-3">{check}</div>}
        </MemberImportDetails>
      </form>
    </ImportStatusCard>
  );
}
