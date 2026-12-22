'use client';

import { MEMBER_IMPORT_CLIENT_MAX_BYTES } from '@/actions/member-import/limits';
import {
  getStaffImportOutcome,
  listStaffImports,
  previewAssignedImport,
  submitMemberImport,
} from '@/actions/member-import/staff';
import { MemberImportCheckSummary } from '@/components/membership/member-import-check-summary';
import { formatPilotDateTime, formatPilotTime } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';
import {
  Button,
  Input,
  Label,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  StaffMemberImportHistory,
  useStaffImportText,
  type StaffImports,
  type StaffSubmission,
} from './StaffMemberImportHistory';

type PreviewAnswer = Awaited<ReturnType<typeof previewAssignedImport>>;
type Preview = NonNullable<Extract<PreviewAnswer, { success: true }>['data']>;
type Eligible = Extract<Preview, { status: 'eligible' }>;
type FormatPreview = Extract<Preview, { status: 'format' }>['preview'];
type Lists = Extract<Preview, { status: 'recorded' | 'existing_upload' }>['lists'];
type Selection = Readonly<{ file: File; entity: string; predecessor: string }>;
/** The retained original request. It lives in component memory only. */
type Attempt = Selection & Readonly<{ key: string; intent: string; dispatched: boolean }>;
type ResultCode =
  | 'recorded'
  | 'existing'
  | 'unknown'
  | 'stillUnknown'
  | 'stale'
  | 'conflict'
  | 'refused'
  | 'unavailable'
  | 'invalid'
  | 'failed';
type Phase =
  | Readonly<{ kind: 'idle' | 'noFile' }>
  | Readonly<{ kind: 'busy'; work: 'checking' | 'submitting' | 'checkingOutcome' }>
  | Readonly<{ kind: 'format'; preview: FormatPreview }>
  | Readonly<{ kind: 'eligible'; attempt: Attempt; ready: Eligible }>
  | Readonly<{ kind: 'result'; code: ResultCode; attempt: Attempt | null; lists: Lists }>;
type Scope =
  | Readonly<{ state: 'loading' | 'error' | 'refused' }>
  | Readonly<{ state: 'ready' | 'refreshing' | 'uncertain'; data: StaffImports }>;

const IDLE: Phase = { kind: 'idle' };
const FILE_CODES: ReadonlySet<string> = new Set(['header', 'empty', 'limit', 'encoding']);
const REFUSED = new Set(['NOT_FOUND', 'FORBIDDEN', 'UNAUTHORIZED', 'MISSING_TENANT']);
const SELECT =
  'w-full rounded-md border bg-background p-2 focus-visible:outline-2 focus-visible:outline-ring';

const result = (code: ResultCode, attempt: Attempt | null = null, lists: Lists = []): Phase => ({
  kind: 'result',
  code,
  attempt,
  lists,
});

function failureCode(code: string | undefined): ResultCode {
  if (code === 'IMPORT_PROOF_STALE') return 'stale';
  if (code === 'IMPORT_CONFLICT') return 'conflict';
  if (code === 'IMPORT_OUTCOME_UNKNOWN') return 'unknown';
  if (code === 'SERVICE_UNAVAILABLE') return 'unavailable';
  if (code === 'VALIDATION_ERROR') return 'invalid';
  return code && REFUSED.has(code) ? 'refused' : 'failed';
}

function requestForm({ file, entity, predecessor }: Selection, fields: Record<string, string>) {
  const form = new FormData();
  form.set('file', file);
  form.set('entity', entity);
  if (predecessor) form.set('predecessor', predecessor);
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

function fromPreview(preview: Preview, selection: Selection, dispatched: boolean): Phase {
  if (preview.status === 'format') return { kind: 'format', preview: preview.preview };
  if (preview.status === 'eligible') {
    const { key, intent } = preview;
    return { kind: 'eligible', ready: preview, attempt: { ...selection, key, intent, dispatched } };
  }
  return result(preview.status === 'recorded' ? 'recorded' : 'existing', null, preview.lists);
}

async function preview(selection: Selection): Promise<Phase> {
  if (selection.file.size > MEMBER_IMPORT_CLIENT_MAX_BYTES) {
    return {
      kind: 'format',
      preview: { ok: false, lines: [{ line: 1, issues: [{ code: 'limit' }] }] },
    };
  }
  try {
    const answer = await previewAssignedImport(requestForm(selection, { mode: 'new' }));
    if (answer.success)
      return answer.data ? fromPreview(answer.data, selection, false) : result('failed');
    return result(failureCode(answer.code));
  } catch {
    return result('failed');
  }
}

async function renew(attempt: Attempt): Promise<Phase> {
  const { key, intent, dispatched } = attempt;
  // While an earlier dispatch is unconfirmed, a failed renewal cannot say that nothing happened.
  const unresolved = (code: ResultCode) =>
    dispatched && (code === 'unavailable' || code === 'failed' || code === 'unknown')
      ? 'stillUnknown'
      : code;
  try {
    const answer = await previewAssignedImport(
      requestForm(attempt, { mode: 'renew', key, intent })
    );
    if (answer.success && answer.data) return fromPreview(answer.data, attempt, dispatched);
    return result(unresolved(answer.success ? 'failed' : failureCode(answer.code)), attempt);
  } catch {
    return result(unresolved('failed'), attempt);
  }
}

async function submit(before: Attempt, proof: string): Promise<Phase> {
  const attempt = { ...before, dispatched: true };
  const { key, intent } = attempt;
  try {
    const answer = await submitMemberImport(
      requestForm(attempt, { key, intent, proof, verified: 'yes' })
    );
    if (answer.success && answer.data) {
      const { status, lists } = answer.data;
      return result(status === 'recorded' ? 'recorded' : 'existing', null, lists);
    }
    const code = answer.success ? 'failed' : failureCode(answer.code);
    // An unclassified server failure after dispatch leaves the write unconfirmed.
    if (code === 'failed') return result('unknown', attempt);
    // An unavailable retry says nothing about the attempt that is still unconfirmed.
    return result(before.dispatched && code === 'unavailable' ? 'stillUnknown' : code, attempt);
  } catch {
    return result('unknown', attempt);
  }
}

async function checkOutcome(attempt: Attempt): Promise<Phase> {
  const { key, intent } = attempt;
  try {
    const answer = await getStaffImportOutcome(requestForm(attempt, { key, intent }));
    if (answer.success && answer.data && answer.data.status !== 'unknown') {
      const { status, lists } = answer.data;
      return result(status === 'recorded' ? 'recorded' : 'existing', null, lists);
    }
    const code = answer.success ? 'stillUnknown' : failureCode(answer.code);
    return result(code === 'refused' || code === 'conflict' ? code : 'stillUnknown', attempt);
  } catch {
    return result('stillUnknown', attempt);
  }
}

function FormatDiagnostics({
  preview: checked,
  focusRequest,
}: Readonly<{ preview: FormatPreview; focusRequest: number }>) {
  const t = useTranslations('sponsors.memberImportTemplate');
  if (checked.ok) return null;
  const issues = checked.lines.flatMap(({ line, issues: found }) =>
    found.map((issue, index) => ({
      line,
      wholeFile: FILE_CODES.has(issue.code),
      key: `${line}-${index}`,
      text:
        issue.code === 'field'
          ? `${t(`fields.${issue.field}`)}: ${t('errors.field')}`
          : t(`errors.${issue.code}`),
    }))
  );
  const file = issues.filter(issue => issue.wholeFile);
  const lines = [...new Set(issues.filter(issue => !issue.wholeFile).map(issue => issue.line))];
  return (
    <MemberImportCheckSummary
      state="format-invalid"
      title={t('check.title')}
      summary={t('check.invalid', { count: checked.lines.length })}
      focusRequest={focusRequest}
      fileIssues={file.length ? { title: t('check.fileIssue'), issues: file } : undefined}
      rowIssues={
        lines.length
          ? {
              caption: t('check.caption'),
              lineHeading: t('check.line'),
              issueHeading: t('check.issue'),
              rows: lines.map(line => ({
                key: String(line),
                lineLabel: `${t('check.line')} ${line}`,
                issues: issues.filter(issue => issue.line === line && !issue.wholeFile),
              })),
            }
          : undefined
      }
    />
  );
}

/** A heading that takes focus once per completed request, with its text announced politely. */
function Outcome({
  title,
  text,
  focusRequest,
  testId,
  children,
}: Readonly<{
  title: string;
  text: string;
  focusRequest: number;
  testId: string;
  children?: React.ReactNode;
}>) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [focusRequest]);
  return (
    <section data-testid={testId} className="min-w-0 space-y-3 rounded-md border p-4">
      <h2
        ref={heading}
        tabIndex={-1}
        className="rounded-sm text-lg font-semibold focus-visible:outline-2 focus-visible:outline-ring"
      >
        {title}
      </h2>
      <p role="status" aria-live="polite" className="text-sm">
        {text}
      </p>
      {children}
    </section>
  );
}

function EligibleSummary({
  ready,
  focusRequest,
  canConfirm,
  onSubmit,
}: Readonly<{
  ready: Eligible;
  focusRequest: number;
  canConfirm: boolean;
  onSubmit: () => void;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const locale = useLocale();
  const [verified, setVerified] = useState(false);
  const verifyId = useId();
  const rows = ready.groups.reduce((sum, group) => sum + group.rowCount, 0);
  const number = (value: number) => formatNumber(value, locale) ?? String(value);
  return (
    <Outcome
      testId="staff-import-eligible"
      title={t('eligible.title')}
      text={t('eligible.summary', { rows: number(rows), groups: number(ready.groups.length) })}
      focusRequest={focusRequest}
    >
      <Table className="[overflow-wrap:anywhere]">
        <TableCaption className="caption-top pb-2 text-start">{t('eligible.caption')}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{t('eligible.position')}</TableHead>
            <TableHead>{t('eligible.group')}</TableHead>
            <TableHead>{t('eligible.rows')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ready.groups.map(group => (
            <TableRow key={group.position}>
              <TableCell>{number(group.position)}</TableCell>
              <TableHead scope="row" className="h-auto p-2 text-foreground">
                {text.target(group.label)}
              </TableHead>
              <TableCell>{number(group.rowCount)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-sm">
        {t('eligible.expires', { time: formatPilotTime(new Date(ready.expiresAt), '—') })}
      </p>
      <div className="flex items-start gap-2">
        <input
          id={verifyId}
          type="checkbox"
          checked={verified}
          onChange={event => setVerified(event.target.checked)}
          className="mt-1 size-4 focus-visible:outline-2 focus-visible:outline-ring"
        />
        <Label htmlFor={verifyId}>{t('verify')}</Label>
      </div>
      <Button
        type="button"
        data-testid="staff-import-submit"
        disabled={!verified || !canConfirm}
        onClick={onSubmit}
      >
        {t('submit')}
      </Button>
    </Outcome>
  );
}

function SelectionForm({
  entities,
  correctable,
  chosen,
  predecessor,
  busy,
  locked,
  ready,
  onEntity,
  onFile,
  onPredecessor,
  onCheck,
}: Readonly<{
  entities: StaffImports['entities'];
  correctable: readonly StaffSubmission[];
  chosen: string;
  predecessor: string;
  busy: boolean;
  /** A dispatched attempt keeps its selection until its answer or a refusal arrives. */
  locked: boolean;
  ready: boolean;
  onEntity: (value: string) => void;
  onFile: (file: File | null) => void;
  onPredecessor: (value: string) => void;
  onCheck: () => void;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const locale = useLocale();
  const ids = useId();
  return (
    <form
      className="space-y-4"
      aria-busy={busy}
      onSubmit={event => {
        event.preventDefault();
        onCheck();
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={`${ids}-entity`}>{t('entity')}</Label>
        <select
          id={`${ids}-entity`}
          className={SELECT}
          value={chosen}
          required
          disabled={locked}
          onChange={event => onEntity(event.target.value)}
        >
          {entities.length > 1 && <option value="" />}
          {entities.map(item => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${ids}-file`}>{t('file')}</Label>
        <Input
          id={`${ids}-file`}
          type="file"
          accept=".csv,text/csv"
          aria-describedby={`${ids}-help`}
          disabled={locked}
          onChange={event => onFile(event.target.files?.[0] ?? null)}
        />
        <p id={`${ids}-help`} className="text-sm text-muted-foreground">
          {t('fileHelp')}
        </p>
      </div>
      {correctable.length > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-correction`}>{t('correction')}</Label>
          <select
            id={`${ids}-correction`}
            className={SELECT}
            value={predecessor}
            disabled={locked}
            onChange={event => onPredecessor(event.target.value)}
          >
            <option value="">{t('noCorrection')}</option>
            {correctable.map(item => (
              <option key={item.listId} value={item.listId}>
                {t('correctionOption', {
                  target: text.target(item.label),
                  submitted: formatPilotDateTime(item.submittedAt, locale, '—'),
                })}
              </option>
            ))}
          </select>
        </div>
      )}
      <Button type="submit" data-testid="staff-import-check" disabled={busy || !ready || !chosen}>
        {t('check')}
      </Button>
    </form>
  );
}

const RENEWABLE: ReadonlySet<ResultCode> = new Set(['stillUnknown', 'stale', 'unavailable']);

function ResultPanel({
  phase,
  focusRequest,
  onCheck,
  onRenew,
}: Readonly<{
  phase: Extract<Phase, { kind: 'result' }>;
  focusRequest: number;
  onCheck: (attempt: Attempt) => void;
  onRenew: (attempt: Attempt) => void;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const { code, attempt, lists } = phase;
  // After a lost acknowledgement the outcome comes first; renewal is offered once it stays open.
  const canCheck = attempt?.dispatched && code !== 'conflict';
  return (
    <Outcome
      testId={`staff-import-result-${code}`}
      title={t(`result.${code}.title`)}
      text={t(`result.${code}.text`)}
      focusRequest={focusRequest}
    >
      {lists.length > 0 && (
        <ul className="list-disc space-y-1 ps-5 text-sm">
          {lists.map(item => (
            <li key={item.listId}>{t('current', { status: text.status(item.current) })}</li>
          ))}
        </ul>
      )}
      {attempt && (
        <div className="flex flex-wrap gap-3">
          {canCheck && (
            <Button
              type="button"
              data-testid="staff-import-check-outcome"
              onClick={() => onCheck(attempt)}
            >
              {t('checkOutcome')}
            </Button>
          )}
          {RENEWABLE.has(code) && (
            <Button
              type="button"
              variant="outline"
              data-testid="staff-import-renew"
              onClick={() => onRenew(attempt)}
            >
              {t('renew')}
            </Button>
          )}
        </div>
      )}
    </Outcome>
  );
}

/** Assigned preview, self-verification, submission and recovery for one staff member. */
export function StaffMemberImport(): React.JSX.Element {
  const t = useTranslations('sponsors.memberImportStaff');
  const [scope, setScope] = useState<Scope>({ state: 'loading' });
  const [page, setPage] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [entity, setEntity] = useState('');
  const [predecessor, setPredecessor] = useState('');
  const [phase, setPhase] = useState<Phase>(IDLE);
  const [completed, setCompleted] = useState(0);
  // A response is used only while its selection generation and its request are both the latest.
  const generation = useRef(0);
  const sequence = useRef(0);
  const reads = useRef(0);
  const working = useRef(false);

  const invalidate = useCallback(() => {
    generation.current += 1;
    working.current = false;
    setPhase(IDLE);
  }, []);

  const refresh = useCallback(
    async (wanted: number) => {
      const read = ++reads.current;
      setScope(current => ('data' in current ? { ...current, state: 'refreshing' } : current));
      let answer: Awaited<ReturnType<typeof listStaffImports>> | null;
      try {
        answer = await listStaffImports({ page: wanted });
      } catch {
        answer = null;
      }
      if (read !== reads.current) return;
      if (answer?.success && answer.data) {
        setPage(wanted);
        setScope({ state: 'ready', data: answer.data });
        return;
      }
      if (answer && !answer.success && answer.code && REFUSED.has(answer.code)) {
        invalidate();
        setScope({ state: 'refused' });
        return;
      }
      setScope(current =>
        'data' in current ? { ...current, state: 'uncertain' } : { state: 'error' }
      );
    },
    [invalidate]
  );

  useEffect(() => {
    void refresh(1);
    return () => {
      // Every later answer belongs to an unmounted selection.
      generation.current += 1;
      reads.current += 1;
    };
  }, [refresh]);

  useEffect(() => {
    const resume = () => {
      if (document.visibilityState === 'visible') void refresh(page);
    };
    document.addEventListener('visibilitychange', resume);
    globalThis.addEventListener('focus', resume);
    return () => {
      document.removeEventListener('visibilitychange', resume);
      globalThis.removeEventListener('focus', resume);
    };
  }, [page, refresh]);

  const data = 'data' in scope ? scope.data : null;
  const entities = data?.entities ?? [];
  const chosen = entity || (entities.length === 1 ? entities[0].id : '');
  const correctable = (data?.submissions ?? []).filter(
    item => item.correctable && item.entity === chosen
  );

  const heldEntity = 'attempt' in phase ? phase.attempt?.entity : undefined;

  // A selection that left the current scope takes its preview, tokens and pending answers with it.
  useEffect(() => {
    if (scope.state !== 'ready') return;
    const held = heldEntity || entity;
    if (held && !scope.data.entities.some(item => item.id === held)) {
      setEntity('');
      setPredecessor('');
      invalidate();
    }
  }, [entity, heldEntity, invalidate, scope]);

  useEffect(() => {
    if (phase.kind !== 'eligible') return;
    const { attempt, ready } = phase;
    const timer = setTimeout(
      () => {
        setPhase(result('stale', attempt));
        setCompleted(count => count + 1);
      },
      Math.max(0, ready.expiresAt - Date.now())
    );
    return () => clearTimeout(timer);
  }, [phase]);

  async function run(
    work: Extract<Phase, { kind: 'busy' }>['work'],
    request: () => Promise<Phase>
  ): Promise<void> {
    if (working.current) return;
    working.current = true;
    const started = generation.current;
    const current = ++sequence.current;
    setPhase({ kind: 'busy', work });
    const next = await request();
    if (started !== generation.current || current !== sequence.current) return;
    working.current = false;
    setPhase(next);
    setCompleted(count => count + 1);
    if (next.kind === 'result' && next.lists.length > 0) void refresh(1);
  }

  function select(change: () => void) {
    change();
    invalidate();
  }

  function check() {
    if (!file) {
      setPhase({ kind: 'noFile' });
      setCompleted(count => count + 1);
      return;
    }
    const selection = { file, entity: chosen, predecessor };
    void run('checking', () => preview(selection));
  }

  if (scope.state === 'loading') {
    return (
      <output data-testid="staff-import-loading" className="block text-sm">
        {t('loading')}
      </output>
    );
  }
  if (!('data' in scope)) {
    const refused = scope.state === 'refused';
    return (
      <div role="alert" data-testid={`staff-import-${scope.state}`} className="space-y-3 text-sm">
        <p>{refused ? t('result.refused.title') : t('loadError')}</p>
        <Button type="button" variant="outline" onClick={() => void refresh(1)}>
          {t('retry')}
        </Button>
      </div>
    );
  }

  return (
    <div className="max-w-3xl min-w-0 space-y-6" data-testid="staff-member-import">
      {entities.length === 0 ? (
        <p data-testid="staff-import-no-assignment" className="text-sm">
          {t('noAssignment')}
        </p>
      ) : (
        <SelectionForm
          entities={entities}
          correctable={correctable}
          chosen={chosen}
          predecessor={predecessor}
          busy={phase.kind === 'busy'}
          locked={phase.kind === 'busy' && phase.work !== 'checking'}
          ready={scope.state === 'ready'}
          onEntity={value =>
            select(() => {
              setEntity(value);
              setPredecessor('');
            })
          }
          onFile={next => select(() => setFile(next))}
          onPredecessor={value => select(() => setPredecessor(value))}
          onCheck={check}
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
          onSubmit={() => void run('submitting', () => submit(phase.attempt, phase.ready.proof))}
        />
      )}
      {phase.kind === 'result' && (
        <ResultPanel
          phase={phase}
          focusRequest={completed}
          onCheck={retained => void run('checkingOutcome', () => checkOutcome(retained))}
          onRenew={retained => void run('checking', () => renew(retained))}
        />
      )}

      {scope.state === 'uncertain' && (
        <div role="alert" data-testid="staff-import-uncertain" className="space-y-3 text-sm">
          <p>{t('loadError')}</p>
          <Button type="button" variant="outline" onClick={() => void refresh(page)}>
            {t('retry')}
          </Button>
        </div>
      )}
      {scope.state === 'refreshing' && (
        <output className="block text-sm">{t('history.refreshing')}</output>
      )}
      <StaffMemberImportHistory
        data={scope.data}
        page={page}
        busy={scope.state === 'refreshing'}
        onPage={next => void refresh(next)}
      />
    </div>
  );
}
