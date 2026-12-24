import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';

import { NothingSentNotice } from './nothing-sent-notice';

type Props = ComponentProps<typeof NothingSentNotice>;
type Recovery = Props['recovery'];

const offer = {} as NonNullable<Recovery['offer']>;

function shown(recovery: Partial<Recovery>, props: Partial<Props> = {}) {
  render(
    <NothingSentNotice
      maybeSent={false}
      recovery={{ enabled: true, offer: null, ready: true, state: 'idle', ...recovery }}
      t={key => `[${key}]`}
      verified={false}
      {...props}
    />
  );
  return screen.queryByTestId('free-start-nothing-sent')?.textContent ?? null;
}

describe('NothingSentNotice', () => {
  it.each<{ name: string; recovery: Partial<Recovery>; text: string | null }>([
    { name: 'a stored copy', recovery: { state: 'saved' }, text: '[sent.nothing][sent.device]' },
    { name: 'no copy', recovery: { enabled: false }, text: '[sent.nothing][sent.page]' },
    { name: 'an older copy', recovery: { state: 'retained' }, text: '[sent.nothing]' },
    { name: 'the copy of another page', recovery: { state: 'conflict' }, text: '[sent.nothing]' },
    { name: 'an offered copy', recovery: { offer, state: 'offer' }, text: null },
  ])('stays true with $name', ({ recovery, text }) => {
    expect(shown(recovery)).toBe(text);
  });

  it('does not deny an earlier sending and still names the stored copy', () => {
    expect(shown({ state: 'saved' }, { maybeSent: true })).toBe('[sent.device]');
  });

  it('says nothing about facts that may have been sent and are not stored', () => {
    expect(shown({ enabled: false }, { maybeSent: true })).toBeNull();
  });

  it('leaves a verified account to its own status', () => {
    expect(shown({ state: 'saved' }, { verified: true })).toBeNull();
  });
});
