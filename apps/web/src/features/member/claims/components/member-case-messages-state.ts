'use client';

import {
  getMessagesForClaim,
  markMessagesAsRead,
  sendMessage,
  type MessageWithSender,
} from '@/actions/messages';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { createClientMessageId } from '@/components/messaging/client-message-id';

/** Mounted only within a keyed case panel: drafts and acknowledgements never cross cases. */
export function useMemberCaseMessages(
  claimId: string,
  userId: string,
  onUnread: () => void,
  sectionRef?: RefObject<HTMLElement | null>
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
  const [opening, setOpening] = useState(0);
  const mounted = useRef(false);
  const request = useRef(0);
  const fetching = useRef(false);
  const sendLock = useRef(false);
  // One retry key per draft text: resending an unchanged draft cannot store it twice.
  const pendingSend = useRef<{ content: string; clientMessageId: string } | null>(null);
  const acknowledged = useRef(new Map<string, MessageWithSender>());
  const markedRead = useRef(new Set<string>());
  const readInFlight = useRef<Promise<void> | null>(null);
  const publicMessage = useCallback(
    (message: MessageWithSender) => message.claimId === claimId && message.isInternal === false,
    [claimId]
  );

  const markRead = useCallback(async (ids: string[]) => {
    try {
      const result = await markMessagesAsRead(ids);
      if (result.success) {
        for (const id of ids) markedRead.current.add(id);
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
    if (!sectionRef) setReadError(false);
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
      if (sectionRef) {
        setUnreadIds(unread);
        if (unread.length) onUnread();
        else setReadError(false);
      } else if (unread.length) {
        await markRead(unread);
      }
    } catch {
      if (current()) setLoadError(true);
    } finally {
      if (current()) {
        fetching.current = false;
        setLoading(false);
      }
    }
  }, [claimId, markRead, onUnread, publicMessage, sectionRef, userId]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const interval = setInterval(() => {
      if (document.visibilityState !== 'hidden' && !fetching.current) void refresh();
    }, 30_000);
    return () => {
      clearInterval(interval);
      fetching.current = false;
      mounted.current = false;
      request.current++;
    };
  }, [refresh]);

  useEffect(() => {
    if (!sectionRef || unreadIds.length === 0) return;
    let active = true;
    let attempted = false;
    const canMarkRead = () => {
      const section = sectionRef.current;
      return (
        active &&
        mounted.current &&
        !attempted &&
        document.visibilityState !== 'hidden' &&
        section &&
        !section.closest('details:not([open])')
      );
    };
    const markShownRead = async () => {
      if (!canMarkRead()) return;
      if (readInFlight.current) await readInFlight.current;
      // A refresh, close or departure may have replaced the visible messages while waiting.
      if (!canMarkRead()) return;
      const ids = unreadIds.filter(id => !markedRead.current.has(id));
      if (!ids.length) return;
      attempted = true;
      const pending = markRead(ids);
      readInFlight.current = pending;
      await pending;
      readInFlight.current = null;
    };
    const onVisibilityChange = () => void markShownRead();
    void markShownRead();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [markRead, opening, sectionRef, unreadIds]);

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
    opened: () => setOpening(count => count + 1),
    refresh,
    send,
  };
}
