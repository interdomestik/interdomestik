import messages from '@/messages/en/sponsors.json';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import {
  eventsOf,
  explore,
  seeded,
  step,
  strangers,
  type Lane,
  type Trace,
} from './member-import-walk.test-support';

// Replays walks of the reducer through the real components. The screen shows the state of the walk;
// everything else that a component or the browser remembers is found in the document.

const WALKS = 200;
const STEPS = 4;
const HEADING = '[data-card-heading]';
/** What the person can set without the reducer: a tick, a chosen file, an opened warning. */
const SET = 'input[type=checkbox]:checked, [aria-expanded=true]';
const UNSET = 'input[type=checkbox]:not(:checked), [aria-expanded=false]';

const all = <Kind extends Element>(selector: string) => [
  ...document.body.querySelectorAll<Kind>(selector),
];
const filled = () =>
  all<HTMLInputElement>('input[type=file]').filter(input => (input.files?.length ?? 0) > 0);

/** Sets everything that a component keeps by itself, and returns what holds it. */
function setAll(): readonly Element[] {
  for (const control of all(UNSET)) fireEvent.click(control);
  for (const input of all<HTMLInputElement>('input[type=file]')) {
    fireEvent.change(input, { target: { files: [new File(['a,b'], 'own-list.csv')] } });
  }
  return [...all(SET), ...filled()];
}

export function walkScreen<State, Event extends Readonly<{ type: string }>>(
  lane: Lane<State, Event>,
  show: (state: State) => ReactElement
) {
  const traces = explore(lane);
  const random = seeded(20_261_222);
  const faults = new Set<string>();
  const cards = new Set<string>();
  let kept = 0;
  // jsdom has no layout, so it cannot scroll.
  Element.prototype.scrollIntoView = () => undefined;

  for (let walk = 0; walk < WALKS; walk += 1) {
    const since = new Map<Element, number>();
    const page = (state: State) => (
      // The marks of the fake server are no message keys; then the key itself is shown.
      <NextIntlClientProvider
        locale="en"
        timeZone="Europe/Skopje"
        messages={messages}
        onError={() => undefined}
      >
        {show(state)}
      </NextIntlClientProvider>
    );
    const check = (trace: Trace<State>) => {
      const told = (fault: string) => faults.add(`${fault} after ${trace.path.at(-1)}`);
      for (const found of strangers(document.body.innerHTML, trace)) told(`shows ${found}`);
      for (const control of [...all(SET), ...filled()]) {
        if (since.get(control) !== trace.epoch) told(`keeps ${control.outerHTML}`);
      }
      for (const heading of all(HEADING)) {
        if (!since.has(heading)) since.set(heading, trace.epoch);
        if (since.get(heading) !== trace.epoch) told('keeps the card of an earlier epoch');
        cards.add(heading.closest<HTMLElement>('[data-testid]')?.dataset.testid ?? '');
      }
    };

    let trace = traces[random(traces.length)];
    const view = render(page(trace.state));
    check(trace);
    for (let more = 0; more < STEPS; more += 1) {
      for (const control of setAll()) {
        since.set(control, trace.epoch);
        kept += 1;
      }
      const events = eventsOf(lane, trace);
      trace = step(lane, trace, events[random(events.length)]);
      view.rerender(page(trace.state));
      check(trace);
    }
    cleanup();
  }
  return { faults: [...faults], cards, kept };
}
