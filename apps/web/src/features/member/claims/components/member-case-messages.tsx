'use client';

import { MessageCircle } from 'lucide-react';

import { formatPilotDateTime } from '@/lib/utils/date';
import { Button, Textarea } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useId, useState, type RefObject } from 'react';
import { MemberClaimSection } from './member-claim-section';
import { useMemberCaseMessagesScroll } from './member-case-messages-scroll';
import { useMemberCaseMessages } from './member-case-messages-state';
import {
  DETAIL_BUTTON,
  DETAIL_CARD,
  DETAIL_OUTLINE_BUTTON,
  DETAIL_HEADING,
  DETAIL_TERM,
} from './member-claim-detail-styles';

interface MemberCaseMessagesProps {
  readonly claimId: string;
  readonly currentUser: { id: string };
  readonly disclosure?: {
    id: string;
    label: string;
    sectionRef: RefObject<HTMLElement | null>;
  };
}

export function MemberCaseMessages(props: MemberCaseMessagesProps) {
  return <CaseMessages key={`${props.claimId}:${props.currentUser.id}`} {...props} />;
}

function CaseMessages({ claimId, currentUser, disclosure }: MemberCaseMessagesProps) {
  const t = useTranslations('messaging');
  const locale = useLocale();
  const inputId = useId();
  const tNotifications = useTranslations('notifications.types');
  const [unseen, setUnseen] = useState(false);
  const sectionRef = disclosure?.sectionRef;
  const onUnread = useCallback(() => {
    if (sectionRef?.current?.closest('details:not([open])')) setUnseen(true);
  }, [sectionRef]);
  const state = useMemberCaseMessages(claimId, currentUser.id, onUnread, sectionRef);
  const scroll = useMemberCaseMessagesScroll(state.messages, state.sentCount);
  let statusMessage = '';
  if (state.sending) statusMessage = t('sending');
  else if (state.sendStatus === 'sent') statusMessage = t('sent');
  else if (state.loading) statusMessage = t('member.loading');

  const panel = (
    <div className={`${DETAIL_CARD} space-y-4 max-sm:p-3`} data-testid="messaging-panel">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <h2 className={DETAIL_HEADING}>{t('title')}</h2>
        <Button
          className={`${DETAIL_OUTLINE_BUTTON} w-full scroll-my-32 sm:w-auto`}
          type="button"
          variant="outline"
          onClick={() => void state.refresh()}
          disabled={state.loading}
        >
          {t(state.loadError || state.readError ? 'retry' : 'member.refresh')}
        </Button>
      </div>
      <div className="min-w-0 space-y-4">
        <p role="status" aria-live="polite" className={DETAIL_TERM}>
          {statusMessage}
        </p>
        {state.loadError && <p role="alert">{t('member.loadError')}</p>}
        {state.readError && <p role="alert">{t('member.readError')}</p>}
        {state.sendStatus === 'error' && <p role="alert">{t('member.sendError')}</p>}
        {!state.loading && !state.loadError && state.messages.length === 0 && (
          <div className="space-y-1 rounded-xl border border-dashed border-[hsl(var(--border-strong))] p-4 text-sm forced-colors:border-[CanvasText]">
            <p className="font-semibold">{t('empty.title')}</p>
            <p className="text-foreground/70">{t('empty.description')}</p>
          </div>
        )}
        {state.messages.length > 0 && (
          <ol
            ref={scroll.ref}
            onScroll={scroll.onScroll}
            tabIndex={0 /* NOSONAR: Keyboard access to this named scroll container. */}
            aria-label={t('title')}
            className="max-h-96 min-w-0 space-y-3 overflow-y-auto rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {state.messages.map(message => (
              <li
                key={message.id}
                className={`min-w-0 rounded-xl border p-3 forced-colors:border-[CanvasText] ${
                  message.senderId === currentUser.id
                    ? 'border-primary/40 bg-[hsl(var(--primary-soft))]'
                    : 'border-[hsl(var(--border-strong))] border-s-4 border-s-primary bg-card'
                }`}
              >
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm text-muted-foreground dark:text-muted-100">
                  <span className="min-w-0 text-base font-bold leading-[1.35] text-foreground [overflow-wrap:anywhere]">
                    {message.sender.name}
                  </span>
                  <time
                    className="min-w-0 tabular-nums"
                    dateTime={new Date(message.createdAt).toISOString()}
                  >
                    {formatPilotDateTime(message.createdAt, locale, '')}
                  </time>
                  {message.senderId === currentUser.id && message.readAt && (
                    <span>{t('member.read')}</span>
                  )}
                </div>
                <p className="mt-3 whitespace-pre-wrap text-base leading-relaxed [overflow-wrap:anywhere]">
                  {message.content}
                </p>
              </li>
            ))}
          </ol>
        )}
        <form
          className="space-y-2 border-t border-[hsl(var(--border-strong))] pt-4 forced-colors:border-[CanvasText]"
          onSubmit={event => {
            event.preventDefault();
            void state.send();
          }}
        >
          <label htmlFor={inputId} className="text-sm font-semibold">
            {t('member.label')}
          </label>
          <Textarea
            data-testid="message-input"
            className="dark:placeholder:text-muted-100"
            id={inputId}
            value={state.draft}
            maxLength={2000}
            disabled={state.sending}
            aria-describedby={`${inputId}-hint`}
            placeholder={t('placeholder')}
            onChange={event => state.setDraft(event.target.value)}
            onKeyDown={event => {
              if (
                (event.ctrlKey || event.metaKey) &&
                event.key === 'Enter' &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void state.send();
              }
            }}
          />
          <p id={`${inputId}-hint`} className={DETAIL_TERM}>
            {t('member.hint')}
          </p>
          <Button
            data-testid="send-message-button"
            type="submit"
            className={`${DETAIL_BUTTON} min-h-14 w-full scroll-my-32 sm:w-auto [@media(any-pointer:coarse)]:min-h-14`}
            disabled={state.sending || !state.draft.trim()}
          >
            {t('member.send')}
          </Button>
        </form>
      </div>
    </div>
  );
  if (!disclosure) return panel;

  const error = state.loadError || state.readError || state.sendStatus === 'error';
  const messageStatusLabel = () => {
    if (error) {
      return t('retry');
    }
    if (unseen) {
      return tNotifications('newMessage');
    }
    return undefined;
  };
  const notice = messageStatusLabel();
  return (
    <MemberClaimSection
      label={disclosure.label}
      icon={MessageCircle}
      notice={notice}
      visibleNotice
      alert={error}
      onToggle={open => {
        if (open) {
          setUnseen(false);
          state.opened();
        }
      }}
    >
      <section
        ref={sectionRef}
        id={disclosure.id}
        aria-label={disclosure.label}
        className="min-w-0 scroll-mt-24"
        data-testid="member-claim-detail-messaging"
        tabIndex={-1}
      >
        {panel}
      </section>
    </MemberClaimSection>
  );
}
