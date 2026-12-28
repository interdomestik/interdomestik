'use client';

import {
  getMessagesForClaim,
  markMessagesAsRead,
  sendMessage,
  type MessageWithSender,
} from '@/actions/messages';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createClientMessageId } from '@/components/messaging/client-message-id';

function canSeeConversation(mounted: boolean, panel: HTMLElement | null): boolean {
  if (!mounted || !panel?.isConnected || document.visibilityState !== 'visible') return false;
  if (panel.closest('[hidden], [inert], details:not([open])')) return false;
  for (let node: HTMLElement | null = panel; node; node = node.parentElement) {
    const { display, visibility, contentVisibility } = getComputedStyle(node);
    if (
      display === 'none' ||
      visibility === 'hidden' ||
      visibility === 'collapse' ||
      contentVisibility === 'hidden'
    ) {
      return false;
    }
  }
  return true;
}

/** Mounted only within a keyed case panel: drafts and acknowledgements never cross cases. */
export function useMemberCaseMessages(
  claimId: string,
  userId: string,
  panelRef: RefObject<HTMLDivElement | null>
) {
  const [messages, setMessages] = useState<MessageWithSender[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [readError, setReadError] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentCount, setSentCount] = useState(0);
  const [sendStatus, setSendStatus] = useState<'idle' | 'sent' | 'error'>('idle');
  const [unreadIds, setUnreadIds] = useState<string[]>([]);
  const [confirmedRead, setConfirmedRead] = useState<ReadonlySet<string>>(() => new Set());
  const [conversationVisible, setConversationVisible] = useState(false);
  const mounted = useRef(false);
  const request = useRef(0);
  const fetching = useRef(false);
  const sendLock = useRef(false);
  // One retry key per draft text: resending an unchanged draft cannot store it twice.
  const pendingSend = useRef<{ content: string; clientMessageId: string } | null>(null);
  const acknowledged = useRef(new Map<string, MessageWithSender>());
  // Refreshes and queued marks need the same confirmation snapshot before React renders it.
  const markedRead = useRef(confirmedRead);
  const readInFlight = useRef<Promise<void> | null>(null);
  const publicMessage = useCallback(
    (message: MessageWithSender) => message.claimId === claimId && message.isInternal === false,
    [claimId]
  );

  const markRead = useCallback(async (ids: string[]) => {
    try {
      const result = await markMessagesAsRead(ids);
      if (result.success) {
        const confirmed = new Set([...markedRead.current, ...ids]);
        markedRead.current = confirmed;
        if (mounted.current) setConfirmedRead(confirmed);
      }
      if (mounted.current) setReadError(!result.success);
    } catch {
      if (mounted.current) setReadError(true);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (fetching.current) return;
    const sequence = ++request.current;
    fetching.current = true;
    const current = () => mounted.current && sequence === request.current;
    setLoading(true);
    setLoadError(false);
    try {
      const result = await getMessagesForClaim(claimId);
      if (!current()) return;
      if (!result.success || !result.messages) {
        setLoadError(true);
        return;
      }
      const visible = result.messages.filter(message => publicMessage(message));
      const merged = new Map(visible.map(message => [message.id, message]));
      acknowledged.current.forEach((message, id) => {
        if (!merged.has(id)) merged.set(id, message);
      });
      setMessages(
        [...merged.values()].sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        )
      );
      const unread = visible
        .filter(message => message.senderId !== userId && !message.readAt)
        .map(message => message.id)
        .filter(id => !markedRead.current.has(id));
      setUnreadIds(unread);
      if (unread.length === 0) setReadError(false);
    } catch {
      if (current()) setLoadError(true);
    } finally {
      if (current()) {
        fetching.current = false;
        setLoading(false);
      }
    }
  }, [claimId, publicMessage, userId]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    void refresh();
    const interval = setInterval(() => {
      if (document.visibilityState !== 'hidden' && !fetching.current) void refresh();
    }, 30_000);
    return () => {
      clearInterval(interval);
      fetching.current = false;
      request.current++;
    };
  }, [refresh]);

  useLayoutEffect(() => {
    if (unreadIds.length === 0) return;
    let active = true;
    let attempted = false;
    const markShownRead = async () => {
      const visible = canSeeConversation(mounted.current, panelRef.current);
      setConversationVisible(visible);
      if (!visible) {
        attempted = false;
        return;
      }
      if (attempted) return;
      if (readInFlight.current) await readInFlight.current;
      // A refresh, concealment or departure may have occurred while another receipt was pending.
      if (!active || attempted || !canSeeConversation(mounted.current, panelRef.current)) return;
      const ids = unreadIds.filter(id => !markedRead.current.has(id));
      if (!ids.length) return;
      attempted = true;
      const pending = markRead(ids);
      readInFlight.current = pending;
      await pending;
      readInFlight.current = null;
    };
    const checkVisibility = () => void markShownRead();
    const observer = new MutationObserver(checkVisibility);
    // The guard changes ancestor attributes even when the tab and disclosure stay open.
    for (let node: HTMLElement | null = panelRef.current; node; node = node.parentElement) {
      observer.observe(node, { attributeFilter: ['hidden', 'inert', 'open', 'class', 'style'] });
    }
    document.addEventListener('visibilitychange', checkVisibility);
    checkVisibility();
    return () => {
      active = false;
      observer.disconnect();
      document.removeEventListener('visibilitychange', checkVisibility);
    };
  }, [markRead, panelRef, unreadIds]);

  const send = async () => {
    const content = draft.trim();
    if (!content || sendLock.current) return;
    sendLock.current = true;
    setSending(true);
    setSendStatus('idle');
    try {
      if (pendingSend.current?.content !== content) {
        pendingSend.current = { content, clientMessageId: createClientMessageId() };
      }
      const result = await sendMessage(
        claimId,
        content,
        false,
        pendingSend.current.clientMessageId
      );
      if (!mounted.current) return;
      if (!result.success) {
        setSendStatus('error');
        return;
      }
      pendingSend.current = null;
      if (result.message && publicMessage(result.message)) {
        const message = result.message;
        acknowledged.current.set(message.id, message);
        setMessages(previous => [...previous.filter(item => item.id !== message.id), message]);
      }
      setDraft('');
      setSendStatus('sent');
      setSentCount(count => count + 1);
      void refresh();
    } catch {
      if (mounted.current) setSendStatus('error');
    } finally {
      sendLock.current = false;
      if (mounted.current) setSending(false);
    }
  };

  return {
    messages,
    draft,
    setDraft,
    loading,
    loadError,
    readError,
    sending,
    sendStatus,
    sentCount,
    hasUnseenReplies: !conversationVisible && unreadIds.some(id => !confirmedRead.has(id)),
    refresh,
    send,
  };
}
