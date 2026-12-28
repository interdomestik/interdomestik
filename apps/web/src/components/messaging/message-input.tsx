'use client';

import { Button } from '@interdomestik/ui/components/button';
import { Checkbox } from '@interdomestik/ui/components/checkbox';
import { Label } from '@interdomestik/ui/components/label';
import { Textarea } from '@interdomestik/ui/components/textarea';
import { Loader2, Lock, Send } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { createClientMessageId } from './client-message-id';

export type AudienceGuidance = Readonly<{ public: string; internal: string }>;

interface MessageInputProps {
  audienceGuidance?: AudienceGuidance;
  audience?: 'public' | 'internal';
  allowInternal?: boolean;
  isAgent?: boolean;
  /** `clientMessageId` stays the same while an unchanged draft is resubmitted after a failure. */
  onSendMessage: (
    content: string,
    isInternal: boolean,
    clientMessageId: string
  ) => Promise<boolean>;
}

type PendingDraft = { content: string; isInternal: boolean; clientMessageId: string };

function MessageAudienceControls({
  toggleId,
  audienceId,
  isInternal,
  isSending,
  dedicatedInternal,
  showSendLabel,
  audienceGuidance,
  onInternalChange,
}: Readonly<{
  toggleId: string;
  audienceId: string;
  isInternal: boolean;
  isSending: boolean;
  dedicatedInternal?: boolean;
  showSendLabel: boolean;
  audienceGuidance?: AudienceGuidance;
  onInternalChange: (value: boolean) => void;
}>) {
  const t = useTranslations('messaging');
  return (
    <>
      <div className="flex min-h-11 min-w-0 items-center gap-2" data-testid="internal-note-row">
        {dedicatedInternal ? (
          <input
            id={toggleId}
            type="checkbox"
            data-testid="internal-note-toggle"
            className="size-4 shrink-0 accent-primary"
            checked={isInternal}
            onChange={event => onInternalChange(event.currentTarget.checked)}
            disabled={isSending}
          />
        ) : (
          <Checkbox
            id={toggleId}
            data-testid="internal-note-toggle"
            className="relative after:absolute after:-inset-3.5 after:content-['']"
            checked={isInternal}
            onCheckedChange={checked => onInternalChange(checked === true)}
            disabled={isSending}
          />
        )}
        <Label
          htmlFor={toggleId}
          className="flex min-h-11 min-w-11 flex-1 cursor-pointer flex-wrap items-center gap-1 text-sm text-muted-foreground [overflow-wrap:anywhere]"
        >
          <Lock aria-hidden="true" className="h-3 w-3 shrink-0" />
          {t('internalNoteLabel')}
        </Label>
      </div>
      {(showSendLabel || !isInternal || dedicatedInternal) && (
        <p
          id={audienceId}
          aria-live="polite"
          className="text-xs text-muted-foreground"
          data-testid={
            isInternal || dedicatedInternal
              ? 'messaging-internal-audience'
              : 'messaging-public-audience'
          }
        >
          {isInternal || dedicatedInternal ? (
            <span data-testid="staff-claim-internal-note-guidance">
              {audienceGuidance?.internal ?? t('internalNote')}
            </span>
          ) : (
            (audienceGuidance?.public ?? t('publicAudience'))
          )}
        </p>
      )}
    </>
  );
}

export function MessageInput({
  audienceGuidance,
  audience,
  allowInternal = false,
  isAgent = false,
  onSendMessage,
}: Readonly<MessageInputProps>) {
  const t = useTranslations('messaging');
  const audienceId = useId();
  const toggleId = useId();
  const showSendLabel = Boolean(audience) || (allowInternal && !isAgent);
  const [content, setContent] = useState('');
  const [internalSelected, setInternalSelected] = useState(false);
  const isInternal = audience === 'internal' || internalSelected;
  const needsSelection = audience === 'internal' && !internalSelected;
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  // One retry key per unchanged draft: resubmitting it after a lost response cannot send it twice.
  const pendingDraft = useRef<PendingDraft | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!content.trim() || isSending || needsSelection) return;

    setIsSending(true);
    setError(null);

    const pending = pendingDraft.current;
    const clientMessageId =
      pending?.content === content && pending.isInternal === isInternal
        ? pending.clientMessageId
        : createClientMessageId();
    pendingDraft.current = { content, isInternal, clientMessageId };
    const success = await onSendMessage(content, isInternal, clientMessageId);

    if (success) {
      pendingDraft.current = null;
      setContent('');
      setInternalSelected(false);
    } else {
      // Error handling
      setError(t('sendError')); // Generic error, parent handles specific logic if needed
    }
    setIsSending(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Submit on Ctrl+Enter or Cmd+Enter
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const QUICK_REPLIES = ['greeting', 'docs_request', 'status_update', 'closing'] as const;

  const handleQuickReply = (key: string) => {
    const text = t(`quickReplies.${key}`);
    setContent(prev => (prev ? `${prev}\n${text}` : text));
  };

  const sendLabel =
    showSendLabel && isInternal ? `${t('member.send')} · ${t('internalNote')}` : t('member.send');
  const SendIcon = showSendLabel && isInternal ? Lock : Send;

  const description =
    audience || (allowInternal && (showSendLabel || !isInternal)) ? audienceId : undefined;
  const audienceControls = allowInternal && (
    <MessageAudienceControls
      toggleId={toggleId}
      audienceId={audienceId}
      dedicatedInternal={audience === 'internal'}
      isInternal={internalSelected}
      isSending={isSending}
      showSendLabel={showSendLabel}
      audienceGuidance={audienceGuidance}
      onInternalChange={setInternalSelected}
    />
  );

  return (
    <form onSubmit={handleSubmit} className="border-t p-4 space-y-3" data-internal={isInternal}>
      {isAgent && (
        <div className="flex gap-2 mb-2 overflow-x-auto pb-2 scrollbar-thin">
          {QUICK_REPLIES.map(key => (
            <Button
              key={key}
              type="button"
              variant="outline"
              size="sm"
              className="whitespace-nowrap h-7 text-xs px-2.5 rounded-full"
              onClick={() => handleQuickReply(key)}
              disabled={isSending}
              data-testid={`quick-reply-${key}`}
            >
              {t(`quickReplies.${key}`)}
            </Button>
          ))}
        </div>
      )}

      {showSendLabel && audienceControls}
      {audience === 'public' && (
        <p
          id={audienceId}
          className="text-xs text-muted-foreground"
          data-testid="messaging-public-audience"
        >
          {audienceGuidance?.public ?? t('publicAudience')}
        </p>
      )}
      <div className={showSendLabel ? 'grid min-w-0 grid-cols-1 gap-2' : 'relative'}>
        <Textarea
          data-testid="message-input"
          aria-label={isInternal ? `${t('placeholder')} · ${t('internalNote')}` : t('placeholder')}
          aria-describedby={description}
          value={content}
          onChange={e => {
            setContent(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={handleKeyDown}
          placeholder={t('placeholder')}
          className={
            showSendLabel
              ? 'min-h-28 min-w-0 resize-y text-base'
              : 'min-h-[80px] pr-14 resize-none sm:pr-12'
          }
          disabled={isSending}
        />
        <Button
          type="submit"
          size={showSendLabel ? 'default' : 'icon'}
          className={
            showSendLabel
              ? 'h-auto min-h-14 w-full gap-2 whitespace-normal px-2 py-3 text-base'
              : 'absolute bottom-2 right-2 h-11 w-11 sm:h-10 sm:w-10'
          }
          disabled={isSending || needsSelection || !content.trim()}
          aria-label={sendLabel}
          data-testid="send-message-button"
        >
          {isSending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <SendIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          {showSendLabel && <span className="min-w-0">{sendLabel}</span>}
        </Button>
      </div>

      {error && (
        <p className="text-xs text-destructive font-medium" data-testid="message-inline-error">
          {error}
        </p>
      )}

      {isAgent && audienceControls}
      <p className="text-xs text-muted-foreground">{t('shortcut')}</p>
    </form>
  );
}
