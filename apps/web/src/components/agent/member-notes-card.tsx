'use client';

import {
  createMemberNote,
  deleteMemberNote,
  getMemberNotes,
  toggleNotePin,
  updateMemberNote,
  type MemberNote,
  type NoteType,
} from '@/actions/member-notes';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui';
import { MessageCircle, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { ReadFailedRetry } from '@/components/shared/read-failed-retry';

import { MemberNoteDialog } from './member-note-dialog';
import { MemberNoteItem } from './member-note-item';
import { isNotesReadFailure } from './member-notes-read';

const NOTES_READ_REJECTED = { success: false, code: 'INTERNAL_SERVER_ERROR' } as const;

interface MemberNotesCardProps {
  memberId: string;
  memberName: string;
  initialNotes?: readonly MemberNote[];
}

/**
 * One card instance per member (keyed by the member id): no state, request or late answer of one
 * member can reach the card of another, because the previous member's instance is unmounted.
 */
export function MemberNotesCard(props: Readonly<MemberNotesCardProps>) {
  return <MemberNotesCardForMember key={props.memberId} {...props} />;
}

function MemberNotesCardForMember({
  memberId,
  memberName,
  initialNotes,
}: Readonly<MemberNotesCardProps>) {
  const t = useTranslations('agent.notes');
  const tCommon = useTranslations('common');
  const router = useRouter();
  // No server list (none given, or the server read failed): this card reads the notes itself.
  const needsInitialRead = initialNotes === undefined;
  const [notes, setNotes] = useState<readonly MemberNote[]>(() => initialNotes ?? []);
  const [isLoading, setIsLoading] = useState(needsInitialRead);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<MemberNote | null>(null);
  const [isPending, startTransition] = useTransition();
  const [noteContent, setNoteContent] = useState('');
  const [noteType, setNoteType] = useState<NoteType>('general');
  // Whether this card's latest read failed (refusals are an empty list, not a failure).
  const [readFailed, setReadFailed] = useState(false);
  const readFailedNow = useRef(false);
  // Whether this member's card is still on screen, and the latest list request: an answer that
  // arrives after the card left, or for a request a newer one replaced, is dropped.
  const mounted = useRef(true);
  const listRequest = useRef(0);
  // The note the editor holds, read by the list refresh without making it a dependency.
  const editingId = useRef<string | null>(null);

  const resetForm = () => {
    editingId.current = null;
    setEditingNote(null);
    setNoteContent('');
    setNoteType('general');
  };

  const fetchNotes = useCallback(async () => {
    const request = ++listRequest.current;
    // A read that rejects (network, aborted action) is a failed read, not an unhandled rejection.
    const result = await getMemberNotes({ memberId }).catch(() => NOTES_READ_REJECTED);
    if (!mounted.current || request !== listRequest.current) return;
    const rows = result.success ? (result.data ?? []) : [];
    setNotes(rows);
    readFailedNow.current = isNotesReadFailure(result);
    setReadFailed(readFailedNow.current);
    // Access ended, the read failed, or the edited note is gone: close the editor and its draft.
    const editing = editingId.current;
    if (!result.success || (editing !== null && !rows.some(row => row.id === editing))) {
      editingId.current = null;
      setIsDialogOpen(false);
      setEditingNote(null);
      setNoteContent('');
      setNoteType('general');
    }
    setIsLoading(false);
  }, [memberId]);

  useEffect(() => {
    mounted.current = true;
    // Read here only without a server list.
    if (needsInitialRead) void fetchNotes();
    return () => {
      mounted.current = false;
    };
  }, [fetchNotes, needsInitialRead]);

  // A server refresh (e.g. after logging an activity) while this card shows a failed read: read
  // again here. The card never adopts a server list after mount, so a refresh that started before
  // a local change cannot bring back what the change removed.
  useEffect(() => {
    if (readFailedNow.current && initialNotes !== undefined) void fetchNotes();
  }, [initialNotes, fetchNotes]);

  // A refused change may mean access ended: show the toast, then re-read the list, which clears
  // the rows and closes the editor if the member is no longer reachable.
  const refuse = async (error: string | undefined, fallback: string) => {
    toast.error(error || t(fallback));
    await fetchNotes();
  };

  const handleOpenDialog = (note?: MemberNote) => {
    if (note) {
      editingId.current = note.id;
      setEditingNote(note);
      setNoteContent(note.content);
      setNoteType(note.type);
    } else {
      resetForm();
    }
    setIsDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setIsDialogOpen(false);
    resetForm();
  };

  const handleSubmit = () => {
    if (!noteContent.trim()) return;
    const editing = editingNote;

    startTransition(async () => {
      const result = editing
        ? await updateMemberNote({ id: editing.id, content: noteContent, type: noteType })
        : await createMemberNote({ memberId, content: noteContent, type: noteType });
      if (!mounted.current) return;
      if (!result.success) {
        await refuse(result.error, editing ? 'updateError' : 'createError');
        return;
      }
      toast.success(editing ? t('noteUpdated') : t('noteCreated'));
      handleCloseDialog();
      await fetchNotes();
      router.refresh();
    });
  };

  const handleDelete = (noteId: string) => {
    startTransition(async () => {
      const result = await deleteMemberNote({ noteId });
      if (!mounted.current) return;
      if (!result.success) {
        await refuse(result.error, 'deleteError');
        return;
      }
      toast.success(t('noteDeleted'));
      setNotes(prev => prev.filter(n => n.id !== noteId));
      router.refresh();
    });
  };

  const handleTogglePin = (noteId: string) => {
    startTransition(async () => {
      const result = await toggleNotePin({ noteId });
      if (!mounted.current) return;
      if (!result.success) {
        await refuse(result.error, 'pinError');
        return;
      }
      const isPinned = result.data?.isPinned;
      // A success without the new state: read the list again rather than guess.
      if (isPinned === undefined) {
        await fetchNotes();
        router.refresh();
        return;
      }
      setNotes(prev => prev.map(n => (n.id === noteId ? { ...n, isPinned } : n)));
      router.refresh();
    });
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="flex items-center justify-center py-8">
            <div className="animate-pulse text-muted-foreground">{t('loading')}</div>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 px-3 pb-3 sm:px-6">
          <CardTitle className="min-w-0 break-words text-lg font-semibold">{t('title')}</CardTitle>
          <Button
            size="sm"
            className="h-auto min-h-9 max-w-full whitespace-normal py-1.5 text-start"
            onClick={() => handleOpenDialog()}
          >
            <Plus className="mr-1 h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">{t('addNote')}</span>
          </Button>
        </CardHeader>
        <CardContent>
          {readFailed && (
            <ReadFailedRetry
              message={t('readFailed')}
              retryLabel={tCommon('tryAgain')}
              testId="member-notes-read-failed"
            />
          )}
          {!readFailed && notes.length === 0 && (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <MessageCircle className="mb-3 h-10 w-10 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">{t('noNotes')}</p>
              <p className="mt-1 text-xs text-muted-foreground/60">
                {t('noNotesDescription', { name: memberName })}
              </p>
            </div>
          )}
          {!readFailed && notes.length > 0 && (
            <div className="space-y-3">
              {notes.map(note => (
                <MemberNoteItem
                  key={note.id}
                  note={note}
                  onEdit={handleOpenDialog}
                  onDelete={handleDelete}
                  onTogglePin={handleTogglePin}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <MemberNoteDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        isEditing={!!editingNote}
        noteContent={noteContent}
        noteType={noteType}
        isPending={isPending}
        onContentChange={setNoteContent}
        onTypeChange={setNoteType}
        onSubmit={handleSubmit}
        onCancel={handleCloseDialog}
      />
    </>
  );
}
