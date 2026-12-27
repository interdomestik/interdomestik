'use client';

import type { MessageWithSender } from '@/actions/messages';
import { Button } from '@interdomestik/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui/components/card';
import { AlertCircle, Loader2, MessageSquare, RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useState, useTransition } from 'react';
import { createClientMessageId } from './client-message-id';
import { MessageInput, type AudienceGuidance } from './message-input';
import { StaffMessageComposers } from './staff-message-composers';
import { MessageThread } from './message-thread';
import { NO_MESSAGES, useMessageReadState } from './use-message-read-state';

export type OptimisticMessage = MessageWithSender & {
  status?: 'pending' | 'failed';
  tempId?: string;
  /** Retry key the server uses to store this draft at most once. */
  clientMessageId?: string;
};

interface MessagingPanelProps {
  readonly claimId: string;
  readonly currentUser: {
    id: string;
    name: string;
    image: string | null;
    role: string;
  };
  readonly isAgent?: boolean;
  readonly allowInternal?: boolean;
  readonly replyGuidance?: ReactNode;
  readonly publicLabel?: string;
  readonly internalLabel?: string;
  readonly audienceGuidance?: AudienceGuidance;
  readonly initialCanAcknowledge?: boolean;
  readonly initialMessages?: MessageWithSender[];
  readonly fetchOnMount?: boolean;
  readonly readOnly?: boolean;
  /** Set when the server-rendered read of this conversation failed. No extra query is issued. */
  readonly initialReadFailed?: boolean;
}

/**
 * Scope shell: keying by claim, user and role guarantees that a new scope never renders the
 * previous history, optimistic sends or draft while its first read is still pending.
 */
export function MessagingPanel(props: MessagingPanelProps) {
  const { claimId, currentUser } = props;
  return (
    <ScopedMessagingPanel key={`${claimId}|${currentUser.id}|${currentUser.role}`} {...props} />
  );
}

function ScopedMessagingPanel({
  claimId,
  currentUser,
  isAgent = false,
  allowInternal = false,
  audienceGuidance,
  publicLabel,
  internalLabel,
  replyGuidance,
  initialMessages = NO_MESSAGES,
  initialCanAcknowledge = false,
  fetchOnMount = true,
  readOnly = false,
  initialReadFailed = false,
}: MessagingPanelProps) {
  const t = useTranslations('messaging');
  const {
    hasLoadedHistory,
    isFirstLoad,
    isReading,
    messages,
    readStatusFailed,
    refresh,
    retrievalFailed,
  } = useMessageReadState({
    claimId,
    currentUserId: currentUser.id,
    initialCanAcknowledge,
    canAcknowledge: !readOnly,
    fetchOnMount,
    initialMessages,
    initialReadFailed,
  });
  const [optimisticMessages, setOptimisticMessages] = useState<OptimisticMessage[]>([]);
  const [isPending, startTransition] = useTransition();

  const handleRefresh = useCallback(() => {
    startTransition(async () => {
      await refresh();
    });
  }, [refresh]);

  const handleSendMessage = async (
    content: string,
    isInternal: boolean,
    clientMessageId: string = createClientMessageId()
  ): Promise<boolean> => {
    const tempId = `temp-${clientMessageId}`;
    const optimisticMessage: OptimisticMessage = {
      id: tempId,
      claimId,
      senderId: currentUser.id,
      content,
      isInternal,
      readAt: null,
      createdAt: new Date(),
      sender: {
        id: currentUser.id,
        name: currentUser.name,
        image: currentUser.image,
        role: currentUser.role,
      },
      status: 'pending',
      tempId,
      clientMessageId,
    };

    // A resubmitted draft replaces its own failed entry instead of showing twice.
    setOptimisticMessages(prev => [...prev.filter(m => m.id !== tempId), optimisticMessage]);

    try {
      const { sendMessage } = await import('@/actions/messages');
      const result = await sendMessage(claimId, content, isInternal, clientMessageId);

      if (result.success) {
        // Remove optimistic message and refresh
        setOptimisticMessages(prev => prev.filter(m => m.id !== tempId));
        handleRefresh();
        return true;
      } else {
        // Mark as failed
        setOptimisticMessages(prev =>
          prev.map(m => (m.id === tempId ? { ...m, status: 'failed' } : m))
        );
        return false;
      }
    } catch {
      setOptimisticMessages(prev =>
        prev.map(m => (m.id === tempId ? { ...m, status: 'failed' } : m))
      );
      return false;
    }
  };

  const handleRetry = (message: OptimisticMessage) => {
    // Remove failed message and resend it under the same key, so a lost success is not duplicated.
    setOptimisticMessages(prev => prev.filter(m => m.id !== message.id));
    void handleSendMessage(message.content, message.isInternal, message.clientMessageId);
  };

  const allMessages = [...messages, ...optimisticMessages].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
  const isBusy = isReading || isPending;
  const showThread = hasLoadedHistory || allMessages.length > 0;

  let conversation: ReactNode = null;
  if (isFirstLoad) {
    conversation = (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
        <span className="sr-only">{t('read.loading')}</span>
      </div>
    );
  } else if (showThread) {
    conversation = (
      <MessageThread
        messages={allMessages}
        currentUser={currentUser}
        isAgent={isAgent}
        onRetry={handleRetry}
      />
    );
  }

  const panel = (
    <Card
      aria-busy={isBusy}
      className={`flex flex-col h-[31.25rem] ${publicLabel ? 'border-0 shadow-none bg-transparent' : 'shadow-sm'}`}
      data-testid="messaging-panel"
    >
      <CardHeader className="flex flex-row shrink-0 items-center justify-between gap-2 py-2.5 px-4 border-b">
        <CardTitle className="min-w-0 text-xs font-semibold uppercase tracking-wider text-muted-foreground/80 flex flex-wrap items-center gap-2 break-words">
          <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t('title')}
          {messages.length > 0 && (
            <span
              className="text-xs text-primary bg-primary/10 px-1.5 py-0.5 rounded-full"
              data-testid="messaging-count"
            >
              {messages.length}
            </span>
          )}
        </CardTitle>
        <Button
          aria-busy={isBusy}
          aria-label={t('read.refresh')}
          className="h-8 w-8 shrink-0"
          data-testid="messaging-refresh"
          disabled={isPending}
          onClick={handleRefresh}
          size="icon"
          variant="ghost"
        >
          <RefreshCw className={`h-4 w-4 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
        </Button>
      </CardHeader>

      {isAgent && !allowInternal ? (
        <p
          className="shrink-0 border-b px-4 py-2 text-xs text-muted-foreground"
          data-testid="messaging-public-audience"
        >
          {t('publicAudience')}
        </p>
      ) : null}

      <CardContent
        className="flex-1 flex flex-col min-h-0 p-0 overflow-y-auto"
        data-testid="messaging-panel-content"
      >
        {retrievalFailed ? (
          <div
            className={
              showThread
                ? 'shrink-0 border-b px-3 py-3 space-y-2'
                : 'flex-1 flex flex-col items-start justify-center gap-3 px-3 py-4'
            }
            data-testid="messaging-read-error"
          >
            <output className="flex items-start gap-2 text-sm text-destructive break-words">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('read.loadError')}</span>
            </output>
            <Button
              aria-busy={isBusy}
              className="h-auto max-w-full whitespace-normal break-words px-3 py-2 text-left"
              data-testid="messaging-read-retry"
              onClick={handleRefresh}
              size="sm"
              type="button"
              variant="outline"
            >
              {t('read.retry')}
            </Button>
          </div>
        ) : null}

        {readStatusFailed ? (
          // Same polite announcement as before: <output> is a status live region natively.
          <output
            className="shrink-0 border-b px-3 py-2 text-xs text-muted-foreground break-words"
            data-testid="messaging-read-status-error"
          >
            {t('read.statusError')}
          </output>
        ) : null}

        {conversation}

        {readOnly ? null : (
          <MessageInput
            allowInternal={allowInternal && !publicLabel}
            audience={publicLabel ? 'public' : undefined}
            audienceGuidance={audienceGuidance}
            isAgent={isAgent}
            onSendMessage={handleSendMessage}
          />
        )}
      </CardContent>
    </Card>
  );
  if (!publicLabel || !allowInternal || readOnly) return panel;
  return (
    <StaffMessageComposers
      panel={panel}
      replyGuidance={replyGuidance}
      audienceGuidance={audienceGuidance}
      publicLabel={publicLabel}
      internalLabel={internalLabel ?? audienceGuidance?.internal ?? t('internalNote')}
      errorLabel={t('sendError')}
      onSendMessage={handleSendMessage}
    />
  );
}
