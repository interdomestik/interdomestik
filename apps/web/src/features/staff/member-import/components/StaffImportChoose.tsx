'use client';

import { Button, Input, Label } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, useLayoutEffect, useRef, type Dispatch } from 'react';
import type { Event, Flow, State } from '../staff-import-state';
import { Facts, ImportStatusCard } from '@/components/membership/member-import-card';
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
}: Readonly<{
  state: State;
  flow: Extract<Flow, { at: 'choose' }>;
  dispatch: Dispatch<Event>;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const fields = useTranslations('sponsors.memberImportTemplate.fields');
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
  const described = [
    ...(fixed ? [] : [orderId]),
    ...(missing ? [`${fileId}-missing`] : []),
    `${fileId}-help`,
  ].join(' ');
  const facts = [
    ...(fixed ? [{ label: t('entity'), value: chosenName }] : []),
    ...(draft.predecessor
      ? [{ label: t('correction'), value: text.returned(draft.predecessor) }]
      : []),
  ];
  return (
    <ImportStatusCard
      testId="staff-import-choose"
      title={t('choose.title')}
      text={
        shown && (
          <div
            data-testid={`staff-import-${shown.title ? 'result' : 'note'}-${note}`}
            className="space-y-1 rounded-xl border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-surface))] p-3"
          >
            {shown.title && <p className="font-semibold">{shown.title}</p>}
            <p>{shown.text}</p>
          </div>
        )
      }
    >
      <form
        className="space-y-4"
        onSubmit={event => {
          event.preventDefault();
          dispatch({ type: 'check' });
        }}
      >
        {facts.length > 0 && <Facts items={facts} />}
        {draft.predecessor && (
          <div className="space-y-3">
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
          <div className="space-y-2">
            <Label htmlFor={entityId}>{t('entity')}</Label>
            <select
              id={entityId}
              className="w-full border border-input bg-card px-3 py-2"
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
            <p id={orderId} className="text-muted-foreground">
              {t('entityFirst')}
            </p>
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor={fileId}>{t('file')}</Label>
          <Input
            ref={picker}
            id={fileId}
            type="file"
            accept=".csv,text/csv"
            data-import-file=""
            // A file is chosen for an entity, so there is none to choose before one is set.
            disabled={!chosen}
            aria-invalid={missing || undefined}
            aria-describedby={described}
          />
          {missing && (
            <p
              id={`${fileId}-missing`}
              data-testid="staff-import-no-file"
              className="font-semibold text-destructive"
            >
              {t('noFile')}
            </p>
          )}
          {draft.file && (
            <p data-testid="staff-import-chosen-file">
              {t('chosenFile', { name: draft.file.name })}
            </p>
          )}
          <p id={`${fileId}-help`} className="text-muted-foreground">
            {t('fileHelp')}
          </p>
        </div>
        <Button
          type="submit"
          className="w-full"
          data-testid="staff-import-check"
          disabled={state.scope.read !== 'ready' || !chosen}
        >
          {t('check')}
        </Button>
        <details>
          <summary className="cursor-pointer py-2.5 font-semibold text-primary">
            {t('templateFields')}
          </summary>
          <p className="text-muted-foreground">{FIELDS.map(field => fields(field)).join(' · ')}</p>
        </details>
      </form>
    </ImportStatusCard>
  );
}
