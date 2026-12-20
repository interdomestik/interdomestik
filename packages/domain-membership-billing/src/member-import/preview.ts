import { skopjeDate } from '../port/calendar';
import { previewMemberImportDiagnostics, type PreviewDiagnostics } from './preview-diagnostics';

/**
 * Checks the format of one v1 sheet held in memory. The caller supplies the evaluation instant;
 * Billing derives the Skopje civil day used as the opening date. Nothing is stored and the result
 * carries no cell values.
 */
export function previewMemberImportFile(
  bytes: Uint8Array,
  asOfEpochMs: number
): PreviewDiagnostics {
  return previewMemberImportDiagnostics(bytes, skopjeDate(new Date(asOfEpochMs)));
}

export type { PreviewDiagnostics } from './preview-diagnostics';
