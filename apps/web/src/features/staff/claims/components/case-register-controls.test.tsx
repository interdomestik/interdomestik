import type { ActionResult } from '@/lib/safe-action';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createContext, startTransition, Suspense, use, useContext, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useRegisterMutation } from './case-register-controls';

const casePath = '/en/staff/claims/case-1';
const handoffsPath = '/en/staff/support-handoffs';
const Pathname = createContext(casePath);
const router = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock('next/navigation', () => ({
  usePathname: () => useContext(Pathname),
  useRouter: () => router,
}));

afterEach(() => router.refresh.mockReset());

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(settle => {
    resolve = settle;
  });
  return { promise, resolve };
}

function Register({ write }: { write: () => ActionResult<undefined> }) {
  const { run, pending } = useRegisterMutation();
  return (
    <button onClick={() => run(write)} type="button">
      {pending ? 'Saving' : 'Save'}
    </button>
  );
}

function RouteHarness({
  write,
  destination,
}: {
  write: () => ActionResult<undefined>;
  destination: Promise<void>;
}) {
  const [path, setPath] = useState(casePath);

  function go(to: string) {
    startTransition(() => setPath(to));
  }

  return (
    <Suspense>
      <Pathname.Provider value={path}>
        {path === casePath ? (
          <>
            <Register write={write} />
            <button onClick={() => go(handoffsPath)} type="button">
              Open handoffs
            </button>
          </>
        ) : (
          <Handoffs ready={destination} back={() => go(casePath)} />
        )}
      </Pathname.Provider>
    </Suspense>
  );
}

function Handoffs({ ready, back }: { ready: Promise<void>; back: () => void }) {
  use(ready);
  return (
    <button onClick={back} type="button">
      Return to case
    </button>
  );
}

it('lets navigation already underway commit and refreshes the saved case when returning', async () => {
  const save = deferred<Awaited<ActionResult<undefined>>>();
  const destination = deferred<void>();
  const write = vi.fn(() => save.promise);
  render(<RouteHarness write={write} destination={destination.promise} />);

  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByRole('button', { name: 'Saving' })).toBeVisible();
  expect(write).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Open handoffs' }));

  await act(async () => save.resolve({ success: true, data: undefined }));
  expect(screen.getByRole('button', { name: 'Open handoffs' })).toBeVisible();
  expect(router.refresh).not.toHaveBeenCalled();

  await act(async () => destination.resolve());
  expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  expect(router.refresh).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Return to case' }));
  expect(screen.getByRole('button', { name: 'Save' })).toBeVisible();
  expect(router.refresh).toHaveBeenCalledOnce();
});

it('refreshes after a successful save when staying on the case', async () => {
  const save = deferred<Awaited<ActionResult<undefined>>>();
  render(<Register write={() => save.promise} />);

  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(router.refresh).not.toHaveBeenCalled();
  await act(async () => save.resolve({ success: true, data: undefined }));

  expect(screen.getByRole('button', { name: 'Save' })).toBeVisible();
  expect(router.refresh).toHaveBeenCalledOnce();
});
