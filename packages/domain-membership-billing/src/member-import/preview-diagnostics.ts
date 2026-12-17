import { type memberImportTemplate, validateMemberImportTemplate } from './template';

type RejectedImport = Extract<ReturnType<typeof validateMemberImportTemplate>, { ok: false }>;
type ValidationIssue = RejectedImport['issues'][number];
type PreviewIssue =
  | Omit<Extract<ValidationIssue, { code: 'field' }>, 'line'>
  | Omit<Exclude<ValidationIssue, { code: 'field' }>, 'line'>;

export type PreviewDiagnostics =
  | { ok: true; version: typeof memberImportTemplate.version; rowCount: number }
  | { ok: false; lines: { line: number; issues: PreviewIssue[] }[] };

export function previewMemberImportDiagnostics(
  bytes: Uint8Array,
  openingDate: string
): PreviewDiagnostics {
  const validation = validateMemberImportTemplate(bytes, openingDate);
  if (validation.ok) {
    return { ok: true, version: validation.version, rowCount: validation.rows.length };
  }

  const issuesByLine = new Map<number, PreviewIssue[]>();
  for (const issue of validation.issues) {
    const lineIssues = issuesByLine.get(issue.line) ?? [];
    const diagnostic =
      issue.code === 'field' ? { code: issue.code, field: issue.field } : { code: issue.code };
    lineIssues.push(diagnostic);
    issuesByLine.set(issue.line, lineIssues);
  }

  const lines = Array.from(issuesByLine, ([line, issues]) => ({ line, issues }));
  return { ok: false, lines };
}
