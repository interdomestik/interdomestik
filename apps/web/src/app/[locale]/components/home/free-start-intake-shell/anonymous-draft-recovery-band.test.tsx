import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en/freeStart.json';
import { AnonymousDraftRecoveryBand } from './anonymous-draft-recovery-band';
// prettier-ignore
import { ANONYMOUS_DRAFT_KEY, ANONYMOUS_DRAFT_TTL_MS, readAnonymousDraft, writeAnonymousDraft, type AnonymousDraftSnapshot } from './anonymous-draft-recovery';
import { useAnonymousDraftRecovery as useAnonymousDraftRecoveryHook } from './use-anonymous-draft-recovery';
// prettier-ignore
vi.mock('next-intl', () => ({ useTranslations: () => ({ raw: (key: string) => key === 'secureSave' ? en.freeStart.secureSave : en.freeStart.localRecoveryDisclosure }) }));
// prettier-ignore
function recovery(state: 'discarded' | 'offer' | 'retained' | 'saved' | 'secure' | 'unavailable', pending = false) { return { clearDeviceCopy: vi.fn(), discard: vi.fn(), offer: state === 'offer' ? { category: 'property', draft: {}, expiresAt: '2026-08-27T12:00:00.000Z', resumeStep: 'preview', updatedAt: '2026-07-28T12:00:00.000Z' } : null, pending, resume: vi.fn(), state }; }
// prettier-ignore
const snapshot: AnonymousDraftSnapshot = { category: 'property', draft: { counterparty: 'Insurer', desiredOutcome: 'repair', incidentDate: '2026-07-15', issueType: 'water_damage', summary: 'Water damaged two rooms.' }, resumeStep: 'preview' }, fp = (draft = snapshot.draft) => JSON.stringify(['property', draft.counterparty, draft.desiredOutcome, draft.incidentDate, draft.issueType, 'preview', draft.summary]);
type HookProps = Omit<Parameters<typeof useAnonymousDraftRecoveryHook>[0], 'allowWrites'> & {
  allowWrites?: boolean;
};
function useAnonymousDraftRecovery(args: HookProps) {
  return useAnonymousDraftRecoveryHook({ ...args, allowWrites: args.allowWrites ?? true });
}
function setupRecovery(lifecycleState: 'idle' | 'loading' | 'saved' | 'saving' = 'idle') {
  const calls: string[] = [],
    onReset = vi.fn(() => {
      calls.push('reset');
    });
  const onRestore = vi.fn(() => calls.push('restore'));
  // prettier-ignore
  const props: HookProps = { activeId: null, category: null, draft: snapshot.draft, lifecycleState, neutralHost: globalThis.location.host, onReset: async beforeReset => { if (beforeReset && !(await beforeReset())) return false; onReset(); return true; }, onRestore, resetCategory: null, step: 'details' };
  const hook = renderHook(value => useAnonymousDraftRecovery(value), { initialProps: props });
  return { ...hook, calls, onReset, onRestore, props };
}
// prettier-ignore
function clearEvent(storageArea: Storage) { const event = new Event('storage') as StorageEvent; Object.defineProperties(event, { key: { value: null }, newValue: { value: null }, storageArea: { value: storageArea } }); return event; }
// prettier-ignore
function updateEvent(storageArea: Storage) { const event = new Event('storage') as StorageEvent; Object.defineProperties(event, { key: { value: ANONYMOUS_DRAFT_KEY }, newValue: { value: 'changed' }, storageArea: { value: storageArea } }); return event; }
type HeldRequest = Readonly<{
  grant: () => void;
  reject: (error: unknown) => void;
  settle: () => void;
}>;
function installHeldLocks(delayed = false) {
  const pending: HeldRequest[] = [],
    aborts: string[] = [];
  let calls = 0;
  // prettier-ignore
  const request = vi.fn((_name: string, options: { signal: AbortSignal }, callback: () => unknown) => { calls += 1; if (calls === 1) return Promise.resolve(callback()); return new Promise((resolve, reject) => { let granted = false, value: unknown; const settle = () => { if (granted) resolve(value); }, entry = { grant: () => { if (options.signal.aborted || granted) return; granted = true; try { value = callback(); if (!delayed) settle(); } catch (error) { reject(error); } }, reject, settle }; pending.push(entry); options.signal.addEventListener('abort', () => { aborts.push('AbortError'); if (!granted) reject(new DOMException('aborted', 'AbortError')); }, { once: true }); }); });
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  return { aborts, pending, request };
}
// prettier-ignore
beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: vi.fn(async (_name, _options, callback) => callback()) } }); });
describe('AnonymousDraftRecoveryBand', () => {
  // prettier-ignore
  it('offers explicit keyboard-reachable resume and discard actions', () => { const value = recovery('offer'); render(<AnonymousDraftRecoveryBand recovery={value as never} />); const offer = screen.getByTestId('anonymous-draft-recovery-offer'); expect(offer).toHaveAccessibleName('Continue notes from this browser?'); expect(screen.getAllByText('We found eligible notes saved on this browser. Choose whether to continue them or discard them from this device.').filter(node => !node.classList.contains('sr-only'))).toHaveLength(1); expect(offer).toHaveTextContent('screened for common medical terms'); expect(offer).toHaveTextContent('Free text cannot be guaranteed free of health details'); expect(offer).toHaveTextContent('expires after 30 days'); expect(offer).toHaveTextContent('discard it at any time'); expect(offer).toHaveTextContent('Secure save is separate'); expect(offer).toHaveTextContent('review the facts before any later handoff'); const resume = screen.getByRole('button', { name: 'Continue with these notes' }); const discard = screen.getByRole('button', { name: 'Discard from this device' }); expect(resume).toHaveClass('min-h-12'); expect(discard).toHaveClass('min-h-12'); fireEvent.click(resume); fireEvent.click(discard); expect(value.resume).toHaveBeenCalledOnce(); expect(value.discard).toHaveBeenCalledOnce(); });
  // prettier-ignore
  it('states the same-browser boundary after a successful local write', () => { render(<AnonymousDraftRecoveryBand recovery={recovery('saved') as never} />); const region = screen.getByTestId('anonymous-draft-recovery-status'); expect(region).toHaveTextContent('only in this browser'); expect(region).toHaveTextContent('not secure save'); expect(region).toHaveTextContent('30 days'); expect(region).toHaveTextContent('private device'); });
  // prettier-ignore
  it.each(['unavailable', 'discarded', 'secure'] as const)('does not claim that a browser copy is saved after the %s terminal state', state => { render(<AnonymousDraftRecoveryBand recovery={recovery(state) as never} />); const region = screen.getByTestId('anonymous-draft-recovery-status'); expect(region).not.toHaveTextContent('Saved on this browser'); expect(region).not.toHaveTextContent('can recover here for 30 days'); expect(region).not.toHaveTextContent('saved automatically only in this browser'); });
  // prettier-ignore
  it('offers an explicit fresh epoch after a sibling discard', () => { const value = recovery('discarded'); render(<AnonymousDraftRecoveryBand recovery={value as never} />); fireEvent.click(screen.getByRole('button', { name: 'Start another draft' })); expect(value.discard).toHaveBeenCalledOnce(); });
  // prettier-ignore
  it('keeps retained-copy truth actionable and disables offer actions while busy', () => { const retained = recovery('retained'); render(<AnonymousDraftRecoveryBand recovery={retained as never} />); const region = screen.getByTestId('anonymous-draft-recovery-status'); expect(region).toHaveTextContent('current edit is not saved'); expect(region).toHaveTextContent('last eligible browser copy remains'); expect(region).toHaveTextContent('may see the notes'); fireEvent.click(screen.getByRole('button', { name: 'Discard from this device' })); expect(retained.discard).toHaveBeenCalledOnce(); const busy = recovery('offer', true); render(<AnonymousDraftRecoveryBand recovery={busy as never} />); expect(screen.getByTestId('anonymous-draft-recovery-offer')).toHaveAttribute('aria-busy', 'true'); screen.getAllByRole('button').slice(-2).forEach(button => expect(button).toBeDisabled()); });
});
describe('anonymous recovery race contracts', () => {
  // prettier-ignore
  it('treats localStorage.clear as invalidation and revalidates a changed offer on resume', async () => { writeAnonymousDraft(localStorage, snapshot, null); const hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('offer')); act(() => globalThis.dispatchEvent(clearEvent(sessionStorage))); expect(hook.result.current.state).toBe('offer'); localStorage.clear(); act(() => globalThis.dispatchEvent(clearEvent(localStorage))); await waitFor(() => expect(hook.result.current.state).toBe('discarded')); const current = writeAnonymousDraft(localStorage, snapshot, null); hook.unmount(); const changed = setupRecovery(); await waitFor(() => expect(changed.result.current.state).toBe('offer')); writeAnonymousDraft(localStorage, { ...snapshot, draft: { ...snapshot.draft, summary: 'Newer tab copy.' } }, current.status === 'saved' ? current.record : null, Date.now() + 10); act(() => changed.result.current.resume()); await waitFor(() => expect(changed.result.current.offer?.draft.summary).toBe('Newer tab copy.')); expect(changed.onRestore).not.toHaveBeenCalled(); });
  // prettier-ignore
  it.each(['expired', 'denied'] as const)('does not restore an offer that became %s', async mode => { const now = Date.now(), clock = vi.spyOn(Date, 'now').mockReturnValue(now); writeAnonymousDraft(localStorage, snapshot, null, now); const hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('offer')); if (mode === 'expired') clock.mockReturnValue(now + ANONYMOUS_DRAFT_TTL_MS + 1); else vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => { throw new DOMException('blocked'); }); act(() => hook.result.current.resume()); await waitFor(() => expect(hook.result.current.state).toBe(mode === 'expired' ? 'discarded' : 'retained')); expect(hook.onRestore).not.toHaveBeenCalled(); expect(hook.result.current.enabled).toBe(false); });
  // prettier-ignore
  it('retains a newer browser revision across secure promotion', async () => { writeAnonymousDraft(localStorage, snapshot, null); const hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('offer')); act(() => hook.result.current.resume()); await waitFor(() => expect(hook.onRestore).toHaveBeenCalled()); const restored = { ...hook.props, category: 'property' as const, step: 'preview' as const }; hook.rerender(restored); hook.rerender({ ...restored, activeId: 'server', lifecycleState: 'saving' }); const current = readAnonymousDraft(localStorage); if (current.status !== 'available') throw new Error('missing recovery record'); writeAnonymousDraft(localStorage, { ...snapshot, draft: { ...snapshot.draft, summary: 'Edit during save.' } }, current.record, Date.now() + 10); hook.rerender({ ...restored, activeFingerprint: fp(), activeId: 'server', lifecycleState: 'saved' }); await waitFor(() => expect(hook.result.current.state).toBe('conflict')); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Edit during save.'); });
  // prettier-ignore
  it('keeps a retained same-page copy current until the next secure save', async () => { writeAnonymousDraft(localStorage, snapshot, null); const hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('offer')); act(() => hook.result.current.resume()); await waitFor(() => expect(hook.onRestore).toHaveBeenCalled()); const restored = { ...hook.props, category: 'property' as const, step: 'preview' as const }, during = { ...snapshot.draft, summary: 'Edit during save.' }, later = { ...snapshot.draft, summary: 'Later edit after save.' }; hook.rerender(restored); hook.rerender({ ...restored, activeId: 'server', lifecycleState: 'saving' }); let grant!: () => void; const held = vi.fn((_name, _options, callback) => new Promise(resolve => { grant = () => resolve(callback()); })); Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: held } }); hook.rerender({ ...restored, activeFingerprint: fp(), activeId: 'server', lifecycleState: 'saved' }); await waitFor(() => expect(held).toHaveBeenCalledOnce()); hook.rerender({ ...restored, activeFingerprint: fp(), activeId: 'server', draft: during, lifecycleState: 'saved' }); act(() => grant()); await waitFor(() => expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Edit during save.')); Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: vi.fn(async (_name, _options, callback) => callback()) } }); hook.rerender({ ...restored, activeFingerprint: fp(), activeId: 'server', draft: later, lifecycleState: 'dirty' }); await waitFor(() => expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Later edit after save.')); hook.rerender({ ...restored, activeFingerprint: fp(later), activeId: 'server', draft: later, lifecycleState: 'saving' }); hook.rerender({ ...restored, activeFingerprint: fp(later), activeId: 'server', draft: later, lifecycleState: 'saved' }); await waitFor(() => expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBeNull()); });
  // prettier-ignore
  it('never relabels an unrelated browser copy as the resumed server draft', async () => { const browserCopy = { ...snapshot, draft: { ...snapshot.draft, summary: 'Browser copy B.' } }; writeAnonymousDraft(localStorage, browserCopy, null); const hook = setupRecovery('loading'); await waitFor(() => expect(hook.result.current.state).toBe('offer')); const server = { ...hook.props, activeId: 'server-a', category: 'property' as const, draft: { ...snapshot.draft, summary: 'Server draft A.' }, lifecycleState: 'saved' as const, step: 'preview' as const }; hook.rerender(server); await waitFor(() => expect(hook.result.current.offer?.draft.summary).toBe('Browser copy B.')); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Browser copy B.'); expect(hook.result.current.state).not.toBe('secure'); });
  it.each([
    { title: 'retires this tab’s predecessor', siblingRewrite: false, state: 'secure' },
    {
      title: 'offers a different revision with the same facts',
      siblingRewrite: true,
      state: 'conflict',
    },
  ])(
    '$title when secure save supersedes a pending browser write',
    async ({ siblingRewrite, state }) => {
      const { aborts, pending, request } = installHeldLocks();
      const hook = setupRecovery();
      await act(async () => {
        await request.mock.results[0].value;
      });
      const initial = { ...hook.props, category: 'property' as const, step: 'preview' as const };
      hook.rerender(initial);
      await act(async () => {
        pending[0].grant();
        await request.mock.results[1].value;
      });
      expect(hook.result.current.state).toBe('saved');
      expect(hook.result.current.offer).toBeNull();
      const predecessor = localStorage.getItem(ANONYMOUS_DRAFT_KEY);
      expect(predecessor).toContain(snapshot.draft.summary);
      const latest = { ...snapshot.draft, summary: 'Server saves pending edit B.' };
      hook.rerender({ ...initial, draft: latest });
      expect(pending).toHaveLength(2);
      expect(hook.result.current.state).toBe('idle');
      hook.rerender({ ...initial, draft: latest, lifecycleState: 'saving' });
      hook.rerender({
        ...initial,
        activeFingerprint: fp(latest),
        activeId: 'server-b',
        draft: latest,
        lifecycleState: 'saved',
      });
      expect(pending).toHaveLength(3);
      expect(aborts).toEqual(['AbortError']);
      expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBe(predecessor);
      let replacement = null;
      if (siblingRewrite) {
        const current = readAnonymousDraft(localStorage);
        if (current.status !== 'available') throw new Error('missing predecessor');
        const rewritten = writeAnonymousDraft(localStorage, snapshot, current.record);
        if (rewritten.status !== 'saved') throw new Error('sibling write failed');
        expect(rewritten.record.updatedAt).not.toBe(current.record.updatedAt);
        replacement = rewritten.record;
      }
      const expectedStorage = siblingRewrite ? localStorage.getItem(ANONYMOUS_DRAFT_KEY) : null;
      await act(async () => {
        pending[2].grant();
        await request.mock.results[3].value;
      });
      expect(hook.result.current.state).toBe(state);
      expect(hook.result.current.offer).toEqual(replacement);
      expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBe(expectedStorage);
    }
  );
  // prettier-ignore
  it('gates a held cold read and binds resume to the current form context', async () => { writeAnonymousDraft(localStorage, snapshot, null); let grant!: () => void; const hold = () => vi.fn((_name, _options, callback) => new Promise(resolve => { grant = () => resolve(callback()); })); let request = hold(); Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } }); const hook = setupRecovery(); await waitFor(() => expect(request).toHaveBeenCalledOnce()); expect(hook.result.current.ready).toBe(false); act(() => grant()); await waitFor(() => expect(hook.result.current.state).toBe('offer')); expect(hook.result.current.ready).toBe(true); request = hold(); Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } }); act(() => hook.result.current.resume()); await waitFor(() => expect(request).toHaveBeenCalledOnce()); hook.rerender({ ...hook.props, activeId: 'server', category: 'property', draft: { ...snapshot.draft, summary: 'Server draft.' }, lifecycleState: 'saved' }); act(() => grant()); await act(async () => Promise.resolve()); expect(hook.onRestore).not.toHaveBeenCalled(); expect(hook.result.current.state).toBe('offer'); });
  // prettier-ignore
  it('binds queued secure promotion and discard to their originating draft epoch', async () => { writeAnonymousDraft(localStorage, snapshot, null); const hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('offer')); act(() => hook.result.current.resume()); await waitFor(() => expect(hook.onRestore).toHaveBeenCalled()); const restored = { ...hook.props, category: 'property' as const, step: 'preview' as const }; hook.rerender(restored); hook.rerender({ ...restored, activeId: 'server-a', lifecycleState: 'saving' }); let grant!: () => void; const held = vi.fn((_name, _options, callback) => new Promise(resolve => { grant = () => resolve(callback()); })); Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: held } }); hook.rerender({ ...restored, activeFingerprint: fp(), activeId: 'server-a', lifecycleState: 'saved' }); await waitFor(() => expect(held).toHaveBeenCalledOnce()); hook.rerender({ ...restored, activeFingerprint: fp({ ...snapshot.draft, summary: 'Secure draft B.' }), activeId: 'server-b', draft: { ...snapshot.draft, summary: 'Secure draft B.' }, lifecycleState: 'saved' }); act(() => grant()); await act(async () => Promise.resolve()); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).not.toContain('Secure draft B.'); hook.unmount(); localStorage.clear(); writeAnonymousDraft(localStorage, snapshot, null); Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: vi.fn(async (_name, _options, callback) => callback()) } }); const discard = setupRecovery(); await waitFor(() => expect(discard.result.current.state).toBe('offer')); let clear!: () => void; const clearHeld = vi.fn((_name, _options, callback) => new Promise(resolve => { clear = () => resolve(callback()); })); Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: clearHeld } }); act(() => discard.result.current.discard()); await waitFor(() => expect(clearHeld).toHaveBeenCalledOnce()); const secureB = { ...discard.props, activeFingerprint: fp({ ...snapshot.draft, summary: 'Secure draft B.' }), activeId: 'server-b', category: 'property' as const, draft: { ...snapshot.draft, summary: 'Secure draft B.' }, lifecycleState: 'saved' as const }; discard.rerender(secureB); act(() => clear()); await waitFor(() => expect(discard.result.current.busy).toBe(false)); expect(discard.onReset).not.toHaveBeenCalled(); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain(snapshot.draft.summary); act(() => discard.result.current.discard()); await waitFor(() => expect(clearHeld).toHaveBeenCalledTimes(2)); discard.rerender({ ...secureB, lifecycleState: 'loading' }); discard.rerender(secureB); act(() => clear()); await act(async () => Promise.resolve()); expect(discard.onReset).not.toHaveBeenCalled(); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain(snapshot.draft.summary); });
  // prettier-ignore
  it('binds every held-lock completion to the current mounted generation', async () => {
    const writes = vi.spyOn(Storage.prototype, 'setItem');
    // prettier-ignore
    const first: HookProps = { activeId: null, category: 'property', draft: { ...snapshot.draft, summary: 'Queued stale facts.' }, lifecycleState: 'idle', neutralHost: globalThis.location.host, onReset: vi.fn(), onRestore: vi.fn(), resetCategory: null, step: 'details' };
    let locks = installHeldLocks(true);
    // prettier-ignore
    function Harness({ grantStale, value }: { grantStale?: boolean; value: HookProps }) { const recovery = useAnonymousDraftRecovery(value); useLayoutEffect(() => { if (grantStale) locks.pending[0]?.grant(); }, [grantStale]); return <output data-testid="held-state">{recovery.state}</output>; }
    const view = render(<Harness value={first} />);
    await waitFor(() => expect(locks.request).toHaveBeenCalledTimes(2));
    view.rerender(<Harness grantStale value={{ ...first, draft: { ...snapshot.draft, summary: 'Current facts.' } }} />);
    await waitFor(() => expect(locks.request).toHaveBeenCalledTimes(3));
    act(() => { locks.pending[1]?.grant(); locks.pending[1]?.settle(); });
    await waitFor(() => expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Current facts.'));
    await waitFor(() => expect(screen.getByTestId('held-state')).toHaveTextContent('saved'));
    act(() => locks.pending[0]?.settle()); await act(async () => Promise.resolve());
    await waitFor(() => expect(screen.getByTestId('held-state')).toHaveTextContent('saved'));
    expect(writes.mock.calls.some(([, value]) => String(value).includes('Queued stale facts.'))).toBe(false);
    view.unmount(); localStorage.clear(); locks = installHeldLocks();
    let hook = renderHook(value => useAnonymousDraftRecovery(value), { initialProps: first });
    await waitFor(() => expect(locks.request).toHaveBeenCalledTimes(2));
    hook.rerender({ ...first, draft: { ...snapshot.draft, summary: 'Hospital treatment' } });
    act(() => locks.pending[0]?.grant());
    await waitFor(() => expect(hook.result.current.state).toBe('idle'));
    expect(locks.aborts).toContain('AbortError');
    expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBeNull();
    hook.unmount(); locks = installHeldLocks();
    hook = renderHook(value => useAnonymousDraftRecovery(value), { initialProps: first });
    await waitFor(() => expect(locks.request).toHaveBeenCalledTimes(2));
    let clearing!: Promise<boolean>; act(() => { clearing = hook.result.current.clearBeforeReset(); });
    await waitFor(() => expect(locks.request).toHaveBeenCalledTimes(3));
    act(() => locks.pending[1]?.grant()); await expect(clearing).resolves.toBe(true);
    act(() => locks.pending[0]?.grant()); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBeNull();
    hook.unmount(); locks = installHeldLocks();
    hook = renderHook(value => useAnonymousDraftRecovery(value), { initialProps: first });
    await waitFor(() => expect(locks.request).toHaveBeenCalledTimes(2));
    hook.unmount(); act(() => locks.pending[0]?.grant());
    expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBeNull();
    locks = installHeldLocks(true); hook = renderHook(value => useAnonymousDraftRecovery(value), { initialProps: first });
    await waitFor(() => expect(locks.request).toHaveBeenCalledTimes(2));
    act(() => locks.pending[0]?.grant()); const granted = localStorage.getItem(ANONYMOUS_DRAFT_KEY), calls = writes.mock.calls.length;
    hook.unmount(); act(() => locks.pending[0]?.settle()); await act(async () => Promise.resolve());
    expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBe(granted); expect(writes).toHaveBeenCalledTimes(calls);
    localStorage.clear(); locks = installHeldLocks(); hook = renderHook(value => useAnonymousDraftRecovery(value), { initialProps: first });
    await waitFor(() => expect(locks.request).toHaveBeenCalledTimes(2));
    act(() => locks.pending[0]?.reject(new Error('denied')));
    await waitFor(() => expect(hook.result.current.state).toBe('unavailable'));
    expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBeNull(); hook.unmount();
  });
  // prettier-ignore
  it('fails the held component lane closed at the five-second timeout', async () => { vi.useFakeTimers(); const locks = installHeldLocks(), props: HookProps = { activeId: null, category: 'property', draft: snapshot.draft, lifecycleState: 'idle', neutralHost: globalThis.location.host, onReset: vi.fn(), onRestore: vi.fn(), resetCategory: null, step: 'details' }, hook = renderHook(value => useAnonymousDraftRecovery(value), { initialProps: props }); try { await act(async () => { await vi.advanceTimersByTimeAsync(2); }); expect(locks.request).toHaveBeenCalledTimes(2); await act(async () => { await vi.advanceTimersByTimeAsync(5_001); }); expect(hook.result.current.state).toBe('unavailable'); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBeNull(); } finally { hook.unmount(); vi.useRealTimers(); } });
  // prettier-ignore
  it('reports a retained copy when exact-revision removal fails after secure promotion', async () => { writeAnonymousDraft(localStorage, snapshot, null); const hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('offer')); act(() => hook.result.current.resume()); await waitFor(() => expect(hook.onRestore).toHaveBeenCalled()); const restored = { ...hook.props, category: 'property' as const, step: 'preview' as const }; hook.rerender(restored); hook.rerender({ ...restored, activeId: 'server', lifecycleState: 'saving' }); const available = localStorage; vi.spyOn(globalThis, 'localStorage', 'get').mockReturnValue({ getItem: available.getItem.bind(available), removeItem: () => { throw new DOMException('blocked'); }, setItem: available.setItem.bind(available) } as unknown as Storage); hook.rerender({ ...restored, activeFingerprint: fp(), activeId: 'server', lifecycleState: 'saved' }); await waitFor(() => expect(hook.result.current.state).toBe('retained')); expect(available.getItem(ANONYMOUS_DRAFT_KEY)).not.toBeNull(); });
  // prettier-ignore
  it('detaches before resume and blocks resume or discard while secure work is pending', async () => { writeAnonymousDraft(localStorage, snapshot, null); const hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('offer')); act(() => hook.result.current.resume()); await waitFor(() => expect(hook.calls).toEqual(['reset', 'restore'])); hook.unmount(); const pending = setupRecovery('saving'); await waitFor(() => expect(pending.result.current.state).toBe('offer')); expect(pending.result.current.pending).toBe(true); act(() => { pending.result.current.resume(); pending.result.current.discard(); }); expect(pending.calls).toEqual([]); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).not.toBeNull(); });
  // prettier-ignore
  it('writes the first real edit after an already-identical preselected reset', async () => { const empty: AnonymousDraftSnapshot['draft'] = { counterparty: '', desiredOutcome: '', incidentDate: '', issueType: '', summary: '' }; const hook = setupRecovery(); hook.rerender({ ...hook.props, category: 'property', draft: empty, resetCategory: 'property' }); await waitFor(() => expect(hook.result.current.state).toBe('saved')); localStorage.clear(); act(() => globalThis.dispatchEvent(clearEvent(localStorage))); hook.rerender({ ...hook.props, category: 'property', draft: { ...empty, summary: 'Stale edit.' }, resetCategory: 'property' }); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBeNull(); await expect(hook.result.current.clearBeforeReset()).resolves.toBe(true); hook.rerender({ ...hook.props, category: 'property', draft: { ...empty, summary: 'First edit.' }, resetCategory: 'property' }); await waitFor(() => expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('First edit.')); });
  // prettier-ignore
  it('retains the last valid record and retries only after a later valid correction', async () => { const hook = setupRecovery(); hook.rerender({ ...hook.props, category: 'property', draft: snapshot.draft }); await waitFor(() => expect(hook.result.current.state).toBe('saved')); const valid = localStorage.getItem(ANONYMOUS_DRAFT_KEY); hook.rerender({ ...hook.props, category: 'property', draft: { ...snapshot.draft, summary: 'Hospital treatment' } }); await waitFor(() => expect(hook.result.current.state).toBe('retained')); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBe(valid); hook.rerender({ ...hook.props, category: 'property', draft: { ...snapshot.draft, summary: 'Corrected property facts.' } }); await waitFor(() => expect(hook.result.current.state).toBe('saved')); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Corrected property facts.'); });
  // prettier-ignore
  it('persists the interaction that recovers after temporary lock denial', async () => { const request = vi.fn().mockRejectedValueOnce(new Error('denied')).mockImplementation(async (_name, _options, callback) => callback()); Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } }); const hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('unavailable')); hook.rerender({ ...hook.props, category: 'property', draft: { ...snapshot.draft, summary: 'Reconcile first.' } }); await waitFor(() => expect(hook.result.current.state).toBe('saved')); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Reconcile first.'); hook.rerender({ ...hook.props, category: 'property', draft: { ...snapshot.draft, summary: 'Retry succeeds.' } }); await waitFor(() => expect(hook.result.current.state).toBe('saved')); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Retry succeeds.'); expect(request).toHaveBeenCalledTimes(4); });
  // prettier-ignore
  it('reconciles a newer sibling copy after temporary denial before retrying', async () => { const seed = writeAnonymousDraft(localStorage, snapshot, null); if (seed.status !== 'saved') throw new Error('seed failed'); const hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('offer')); const request = vi.fn().mockRejectedValueOnce(new Error('denied')).mockImplementation(async (_name, _options, callback) => callback()); Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } }); act(() => hook.result.current.resume()); await waitFor(() => expect(hook.result.current.state).toBe('retained')); writeAnonymousDraft(localStorage, { ...snapshot, draft: { ...snapshot.draft, summary: 'Newer sibling copy.' } }, seed.record, Date.now() + 10); hook.rerender({ ...hook.props, category: 'property', draft: { ...snapshot.draft, summary: 'Denied candidate.' } }); await waitFor(() => expect(hook.result.current.offer?.draft.summary).toBe('Newer sibling copy.')); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).not.toContain('Denied candidate.'); act(() => hook.result.current.resume()); await waitFor(() => expect(hook.onRestore).toHaveBeenCalled()); hook.rerender({ ...hook.props, category: 'property', draft: { ...snapshot.draft, summary: 'Fresh retry.' } }); await waitFor(() => expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Fresh retry.')); });
  // prettier-ignore
  it('retains valid local B but validates storage before claiming an idempotent mismatch', async () => { writeAnonymousDraft(localStorage, snapshot, null); const hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('offer')); act(() => hook.result.current.resume()); await waitFor(() => expect(hook.onRestore).toHaveBeenCalled()); const draftB = { ...snapshot.draft, summary: 'Local B.' }, restored = { ...hook.props, category: 'property' as const, draft: draftB, step: 'preview' as const }; hook.rerender(restored); await waitFor(() => expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Local B.')); hook.rerender({ ...restored, lifecycleState: 'saving' }); hook.rerender({ ...restored, activeFingerprint: fp(), activeId: 'server-a', lifecycleState: 'saved' }); await waitFor(() => expect(hook.result.current.state).toBe('conflict')); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Local B.'); hook.unmount(); localStorage.clear(); writeAnonymousDraft(localStorage, snapshot, null); const invalid = setupRecovery(); await waitFor(() => expect(invalid.result.current.state).toBe('offer')); act(() => invalid.result.current.resume()); await waitFor(() => expect(invalid.onRestore).toHaveBeenCalled()); const invalidRestored = { ...invalid.props, category: 'property' as const, step: 'preview' as const }; invalid.rerender(invalidRestored); invalid.rerender({ ...invalidRestored, lifecycleState: 'saving' }); localStorage.setItem(ANONYMOUS_DRAFT_KEY, '{'); const available = localStorage; vi.spyOn(globalThis, 'localStorage', 'get').mockReturnValue({ getItem: available.getItem.bind(available), removeItem: () => { throw new DOMException('blocked'); }, setItem: available.setItem.bind(available) } as unknown as Storage); invalid.rerender({ ...invalidRestored, activeFingerprint: 'server-b', activeId: 'server-b', lifecycleState: 'saved' }); await waitFor(() => expect(invalid.result.current.state).toBe('unavailable')); expect(invalid.result.current.state).not.toBe('retained'); });
  // prettier-ignore
  it('does not renew an unchanged copy during secure manage state changes', async () => { const now = Date.now(), clock = vi.spyOn(Date, 'now').mockReturnValue(now); writeAnonymousDraft(localStorage, snapshot, null, now); const writes = vi.spyOn(Storage.prototype, 'setItem'), hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('offer')); act(() => hook.result.current.resume()); await waitFor(() => expect(hook.onRestore).toHaveBeenCalled()); const restored = { ...hook.props, category: 'property' as const, step: 'preview' as const }, before = localStorage.getItem(ANONYMOUS_DRAFT_KEY), count = writes.mock.calls.length; clock.mockReturnValue(now + ANONYMOUS_DRAFT_TTL_MS - 1); hook.rerender({ ...restored, lifecycleState: 'loading' }); hook.rerender(restored); await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); expect(writes).toHaveBeenCalledTimes(count); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBe(before); });
  // prettier-ignore
  it('preserves the next edit after secure-copy removal fails', async () => { writeAnonymousDraft(localStorage, snapshot, null); const hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('offer')); act(() => hook.result.current.resume()); await waitFor(() => expect(hook.onRestore).toHaveBeenCalled()); const restored = { ...hook.props, category: 'property' as const, step: 'preview' as const }, available = localStorage; hook.rerender({ ...restored, lifecycleState: 'saving' }); vi.spyOn(globalThis, 'localStorage', 'get').mockReturnValue({ getItem: available.getItem.bind(available), removeItem: () => { throw new DOMException('blocked'); }, setItem: available.setItem.bind(available) } as unknown as Storage); hook.rerender({ ...restored, activeFingerprint: fp(), activeId: 'server-a', lifecycleState: 'saved' }); await waitFor(() => expect(hook.result.current.state).toBe('retained')); vi.restoreAllMocks(); hook.rerender({ ...restored, activeFingerprint: fp(), activeId: 'server-a', draft: { ...snapshot.draft, summary: 'Edit B after retained A.' }, lifecycleState: 'dirty' }); await waitFor(() => expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Edit B after retained A.')); expect(hook.result.current.offer).toBeNull(); });
  // prettier-ignore
  it('reconciles denial or a missing cached revision and saves the triggering edit', async () => { const now = Date.now(); vi.spyOn(Date, 'now').mockReturnValue(now); const hook = setupRecovery(); hook.rerender({ ...hook.props, category: 'property' }); await waitFor(() => expect(hook.result.current.state).toBe('saved')); const available = localStorage, event = updateEvent(available); vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => { throw new DOMException('blocked'); }); act(() => globalThis.dispatchEvent(event)); await waitFor(() => expect(hook.result.current.state).toBe('retained')); vi.restoreAllMocks(); vi.spyOn(Date, 'now').mockReturnValue(now); localStorage.clear(); hook.rerender({ ...hook.props, category: 'property', draft: { ...snapshot.draft, summary: 'Missing-copy reconciliation.' } }); await waitFor(() => expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Missing-copy reconciliation.')); expect(hook.result.current.state).toBe('saved'); hook.rerender({ ...hook.props, category: 'property', draft: { ...snapshot.draft, summary: 'Recovered edit.' } }); await waitFor(() => expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain('Recovered edit.')); });
  // prettier-ignore
  it('marks a post-turn stale first write unavailable without a save claim', async () => { const now = Date.now(), clock = vi.spyOn(Date, 'now').mockReturnValue(now), locks = installHeldLocks(), hook = setupRecovery(); hook.rerender({ ...hook.props, category: 'property' }); await waitFor(() => expect(locks.request).toHaveBeenCalledTimes(2)); clock.mockReturnValue(now + ANONYMOUS_DRAFT_TTL_MS); act(() => locks.pending[0]?.grant()); await waitFor(() => expect(hook.result.current.state).toBe('unavailable')); expect(hook.result.current.enabled).toBe(false); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toBeNull(); });
  // prettier-ignore
  it('keeps the prior eligible copy visible when a pending edit becomes ineligible', async () => { writeAnonymousDraft(localStorage, snapshot, null); const hook = setupRecovery(); await waitFor(() => expect(hook.result.current.state).toBe('offer')); act(() => hook.result.current.resume()); await waitFor(() => expect(hook.onRestore).toHaveBeenCalled()); const locks = installHeldLocks(); hook.rerender({ ...hook.props, category: 'property', draft: { ...snapshot.draft, summary: 'Eligible pending edit.' }, step: 'preview' }); await waitFor(() => expect(locks.request).toHaveBeenCalledOnce()); hook.rerender({ ...hook.props, category: 'property', draft: { ...snapshot.draft, summary: 'Hospital treatment' }, step: 'preview' }); await waitFor(() => expect(hook.result.current.state).toBe('retained')); expect(hook.result.current.enabled).toBe(false); expect(localStorage.getItem(ANONYMOUS_DRAFT_KEY)).toContain(snapshot.draft.summary); Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: vi.fn(async (_name, _options, callback) => callback()) } }); await expect(hook.result.current.clearBeforeReset()).resolves.toBe(true); hook.rerender({ ...hook.props, category: null, resetCategory: null, step: 'category' }); expect(hook.result.current.enabled).toBe(true); });
});
