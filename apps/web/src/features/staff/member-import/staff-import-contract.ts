import type {
  listStaffImports,
  previewAssignedImport,
  submitMemberImport,
} from '@/actions/member-import/staff';
import type { Failed, Viewed } from '@/components/membership/member-import-answers';
import type { Listed } from '@/components/membership/member-import-rules';

// The shapes the staff import screen exchanges with its four server actions. Types only.

type DataOf<Action extends (...input: never[]) => Promise<unknown>> = NonNullable<
  Extract<Awaited<ReturnType<Action>>, { success: true }>['data']
>;
type Preview = DataOf<typeof previewAssignedImport>;

// The tag is read once, at the answer, and is no part of what the screen shows.
export type StaffImports = Omit<DataOf<typeof listStaffImports>, 'viewer'>;
export type StaffSubmission = StaffImports['submissions'][number];
export type Eligible = Omit<Extract<Preview, { status: 'eligible' }>, 'viewer'>;
export type FormatPreview = Extract<Preview, { status: 'format' }>['preview'];
export type RecordedList = DataOf<typeof submitMemberImport>['lists'][number];

/** What one submission is about. The file is a copy in memory; nothing here is stored or logged. */
export type Source = Readonly<{
  file: File;
  entity: string;
  predecessor: StaffSubmission | null;
}>;
/** The original request, unchanged by every outcome check, renewal and repeated submission. */
export type Original = Readonly<{
  file: File;
  entity: string;
  predecessor: string | null;
  key: string;
  intent: string;
}>;
/** What a renewed request may say about itself, added by the request layer to its own answer. */
export type Named = Readonly<{ fileName: string; entity: string; predecessor: string | null }>;

export type ListAnswer = Listed<StaffImports>;
export type ImportAnswer =
  | Failed
  /** `viewer` is null only for a file that was refused here and never sent. */
  | Readonly<{ status: 'format'; preview: FormatPreview; viewer: string | null }>
  | (Viewed &
      Readonly<{
        status: 'eligible';
        ready: Eligible;
        /** Null for a new check, whose selection is on the screen. */
        original: Named | null;
      }>)
  | (Viewed & Readonly<{ status: 'unknown' }>)
  | (Viewed &
      Readonly<{
        status: 'found';
        /** `existing`: the same content under another key; this attempt recorded nothing. */
        kind: 'recorded' | 'existing';
        lists: readonly RecordedList[];
      }>);
