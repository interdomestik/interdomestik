import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';

import de from '@/messages/de/agent.json';
import en from '@/messages/en/agent.json';
import mk from '@/messages/mk/agent.json';
import sq from '@/messages/sq/agent.json';
import sr from '@/messages/sr/agent.json';

import { MemberNoteDialog } from './member-note-dialog';

vi.unmock('next-intl');

it.each(Object.entries({ sq, mk, en, de, sr }))(
  'describes the note input in %s',
  (locale, messages) => {
    render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <MemberNoteDialog
          open
          isEditing={false}
          isPending={false}
          noteContent=""
          noteType="general"
          onOpenChange={vi.fn()}
          onContentChange={vi.fn()}
          onTypeChange={vi.fn()}
          onSubmit={vi.fn()}
          onCancel={vi.fn()}
        />
      </NextIntlClientProvider>
    );
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription(
      messages.agent.notes.officeHint
    );
  }
);
