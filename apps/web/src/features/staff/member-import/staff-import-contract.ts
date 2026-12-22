import type {
  listStaffImports,
  previewAssignedImport,
  submitMemberImport,
} from '@/actions/member-import/staff';

// The shapes the staff import screen exchanges with its four server actions. Types and one reader.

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

/**
 * The tag every successful answer carries: opaque, bound to the live session, actor and role, and
 * used only to notice that they changed. An answer without one cannot be attributed, so it does not
 * count as a success.
 */
type Viewed = Readonly<{ viewer: string }>;
export function viewerOf(data: object): Viewed['viewer'] | null {
  return 'viewer' in data && typeof data.viewer === 'string' && data.viewer ? data.viewer : null;
}

/** What one submission is about. The file is a copy in memory; nothing here is stored or logged. */
export type Source = Readonly<{
  file: File;
  entity: string;
  predecessor: StaffSubmission | null;
}>;
/** The original request, unchanged by every outcome check, renewal and repeated submission. */
export type Original = Source & Readonly<{ key: string; intent: string }>;

/** `lost`: no answer, or one that classifies nothing. After a submission it proves nothing. */
export type FailureCode = 'stale' | 'conflict' | 'refused' | 'unavailable' | 'invalid' | 'lost';
export type Failed = Readonly<{ status: 'failed'; code: FailureCode }>;
export type ListAnswer = Failed | (Viewed & Readonly<{ status: 'listed'; imports: StaffImports }>);
export type ImportAnswer =
  | Failed
  /** `viewer` is null only for a file that was refused here and never sent. */
  | Readonly<{ status: 'format'; preview: FormatPreview; viewer: string | null }>
  | (Viewed & Readonly<{ status: 'eligible'; ready: Eligible }>)
  | (Viewed & Readonly<{ status: 'unknown' }>)
  | (Viewed &
      Readonly<{
        status: 'found';
        /** `existing`: the same content under another key; this attempt recorded nothing. */
        kind: 'recorded' | 'existing';
        lists: readonly RecordedList[];
      }>);
