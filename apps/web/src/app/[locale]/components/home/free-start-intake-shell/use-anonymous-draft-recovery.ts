'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
// prettier-ignore
import { ANONYMOUS_DRAFT_KEY, createAnonymousDraftSnapshot, getAnonymousDraftStorage, readAnonymousDraft, removeAnonymousDraft, runAnonymousDraftLocked, sameAnonymousDraftRecord, writeAnonymousDraft, type AnonymousDraftRecord, type AnonymousDraftSnapshot, type LockedResult, type ReadResult } from './anonymous-draft-recovery';
import { EMPTY_DRAFT } from './constants';
import type { DraftRestorationLease } from './draft-lifecycle-restoration';
import {
  draftFingerprint,
  type CategoryId,
  type DraftSaveState,
  type DraftState,
  type StepId,
} from './types';
// prettier-ignore
type RecoveryState = 'idle' | 'saved' | 'offer' | 'conflict' | 'retained' | 'unavailable' | 'discarded' | 'secure';
// prettier-ignore
type Args = Readonly<{ activeFingerprint?: string | null; activeId: string | null; allowWrites: boolean; category: CategoryId | null; draft: DraftState; lifecycleState: DraftSaveState; neutralHost?: string | null; onExternalChange?: () => void; onReset: (beforeReset?: () => Promise<boolean> | boolean) => void | boolean | Promise<void | boolean>; onRestore: (draft: AnonymousDraftSnapshot, lease?: DraftRestorationLease) => unknown; onRestoreReset?: () => Promise<DraftRestorationLease | null> | DraftRestorationLease | null; resetCategory: CategoryId | null; step: StepId }>;
// prettier-ignore
function isNeutralHost(configured?: string | null) { return typeof location !== 'undefined' && (location.hostname.toLowerCase() === 'ida.localhost' || configured?.toLowerCase() === location.host.toLowerCase()); }
function recordFingerprint(value: AnonymousDraftSnapshot) {
  return draftFingerprint(value.category, value.draft, value.resumeStep);
}
// prettier-ignore
function fingerprint(category: CategoryId | null, draft: DraftState, step: StepId) { const value = category ? createAnonymousDraftSnapshot(category, draft, step) : null; return value ? recordFingerprint(value) : JSON.stringify([category, draft, step]); }
// prettier-ignore
function captureTime() { try { const now = Date.now(); return Number.isFinite(now) ? now : null; } catch { return null; } }
type LockedRun<T> = Readonly<{ current: boolean; result: LockedResult<T | null> }>;
// prettier-ignore
function readState(fromEvent: boolean, matches: boolean): RecoveryState { if (!fromEvent) { return 'offer'; } return matches ? 'saved' : 'conflict'; }
type Promotion = { observed: Set<string>; source: string; targetId: string | null };
/** The final server receipt names current facts that this continuous saving window held. */
function acknowledgedFingerprint(
  promotion: Promotion,
  server: string | null | undefined,
  current: string
): string {
  return server === current && promotion.observed.has(current) ? current : promotion.source;
}
// prettier-ignore
export function useAnonymousDraftRecovery(args: Args) {
  // prettier-ignore
  const [busy, setBusy] = useState(false), [enabled, setEnabled] = useState(false), [offer, setOffer] = useState<AnonymousDraftRecord | null>(null), [ready, setReady] = useState(false), [retry, setRetry] = useState(0), [state, setState] = useState<RecoveryState>('idle');
  // prettier-ignore
  const abortRef = useRef<AbortController | null>(null), actionBusy = useRef(false), activeIdRef = useRef(args.activeId), contextEpoch = useRef(0), contextValueRef = useRef(''), currentContextRef = useRef(''), currentFingerprintRef = useRef(''), currentSnapshotRef = useRef<AnonymousDraftSnapshot | null>(null), generation = useRef(0), interaction = useRef(false), invalidated = useRef(false), knownRecord = useRef<AnonymousDraftRecord | null>(null), localWrites = useRef(0), mounted = useRef(true), offerRequired = useRef(false), promotionFingerprint = useRef<Promotion | null>(null), reconcileAbortRef = useRef<AbortController | null>(null), reconciliation = useRef(false), suppression = useRef<{ from: string; to: string } | null>(null), terminalInvalidation = useRef(false), previousLifecycle = useRef(args.lifecycleState);
  const offeredRecord = useRef<AnonymousDraftRecord | null>(null);
  const writtenRecord = useRef<AnonymousDraftRecord | null>(null);
  const clearRecords = useCallback(() => {
    knownRecord.current = null;
    offeredRecord.current = null;
    writtenRecord.current = null;
  }, []);
  useEffect(() => {
    if (offer) offeredRecord.current = offer;
  }, [offer]);
  const neutralHost = isNeutralHost(args.neutralHost), currentSnapshot = args.category ? createAnonymousDraftSnapshot(args.category, args.draft, args.step) : null, currentFingerprint = currentSnapshot ? recordFingerprint(currentSnapshot) : fingerprint(args.category, args.draft, args.step), contextValue = JSON.stringify([currentFingerprint, args.activeId, args.lifecycleState]); if (contextValueRef.current !== contextValue) { contextValueRef.current = contextValue; contextEpoch.current += 1; } const currentContext = JSON.stringify([contextEpoch.current, contextValue]); activeIdRef.current = args.activeId; currentContextRef.current = currentContext; currentFingerprintRef.current = currentFingerprint; currentSnapshotRef.current = currentSnapshot;
  // prettier-ignore
  const resetFingerprint = fingerprint(args.resetCategory, EMPTY_DRAFT, args.resetCategory ? 'details' : 'category'), pending = args.lifecycleState === 'saving' || args.lifecycleState === 'loading', promotion = promotionFingerprint.current, copyCurrent = Boolean(knownRecord.current && recordFingerprint(knownRecord.current) === currentFingerprint), activeCopyCurrent = Boolean(args.activeId && ((args.lifecycleState === 'saved' && promotion && (!promotion.targetId || promotion.targetId === args.activeId)) || (!knownRecord.current && args.lifecycleState === 'saved') || copyCurrent));
  // prettier-ignore
  const markUnavailable = useCallback((retainKnown = true) => { if (terminalInvalidation.current) { reconciliation.current = false; setEnabled(false); setOffer(null); setState('discarded'); return; } reconciliation.current = true; setEnabled(false); setOffer(null); if (!retainKnown) { clearRecords(); } setState(retainKnown && knownRecord.current ? 'retained' : 'unavailable'); }, [clearRecords]);
  // prettier-ignore
  const markRetained = useCallback(() => { reconciliation.current = true; setEnabled(false); setOffer(null); setState('retained'); }, []);
  // prettier-ignore
  const supersede = useCallback(() => { generation.current += 1; abortRef.current?.abort(); reconcileAbortRef.current?.abort(); abortRef.current = null; reconcileAbortRef.current = null; }, []);
  // prettier-ignore
  const runLocked = useCallback(async <T,>(task: (current: () => boolean, executionNow: number) => T, boundContext?: string): Promise<LockedRun<T>> => { const id = ++generation.current; abortRef.current?.abort(); reconcileAbortRef.current?.abort(); const controller = new AbortController(); abortRef.current = controller; const current = () => mounted.current && generation.current === id && (!boundContext || currentContextRef.current === boundContext); const result = await runAnonymousDraftLocked(() => { if (!current()) { return null; } const executionNow = Date.now(); if (!Number.isFinite(executionNow)) { throw new TypeError('invalid clock'); } return task(current, executionNow); }, controller.signal); if (abortRef.current === controller) { abortRef.current = null; } return { current: current(), result }; }, []);
  // prettier-ignore
  const runReconcile = useCallback(async <T,>(task: (current: () => boolean, executionNow: number) => T): Promise<LockedRun<T>> => { const id = generation.current; reconcileAbortRef.current?.abort(); const controller = new AbortController(); reconcileAbortRef.current = controller; const current = () => mounted.current && generation.current === id; const result = await runAnonymousDraftLocked(() => { if (!current()) { return null; } const executionNow = Date.now(); if (!Number.isFinite(executionNow)) { throw new TypeError('invalid clock'); } return task(current, executionNow); }, controller.signal); if (reconcileAbortRef.current === controller) { reconcileAbortRef.current = null; } return { current: current(), result }; }, []);
  // prettier-ignore
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; supersede(); }; }, [supersede]);
  // prettier-ignore
  const applyRead = useCallback((result: ReadResult, fromEvent = false) => { if (result.status === 'unavailable' || result.status === 'invalid') { return markUnavailable(result.status !== 'invalid'); } reconciliation.current = false; setEnabled(true); if (result.status === 'none') { terminalInvalidation.current = fromEvent; offerRequired.current = false; clearRecords(); setOffer(null); if (fromEvent) { invalidated.current = true; setEnabled(false); } setState(fromEvent ? 'discarded' : 'idle'); return; } terminalInvalidation.current = false; const matches = recordFingerprint(result.record) === currentFingerprintRef.current; offerRequired.current = !fromEvent || !matches; knownRecord.current = result.record; if (fromEvent && matches) { invalidated.current = false; } setOffer(fromEvent && matches ? null : result.record); setState(readState(fromEvent, matches)); }, [clearRecords, markUnavailable]);
  // prettier-ignore
  useEffect(() => { if (!neutralHost) { supersede(); setEnabled(false); setOffer(null); setReady(true); setState('idle'); return; } void runLocked((current, now) => current() ? readAnonymousDraft(getAnonymousDraftStorage(), now) : null).then(({ current, result }) => { if (!current) { return; } if (result.status === 'unavailable' || !result.value) { markUnavailable(); } else { applyRead(result.value); } setReady(true); }); }, [applyRead, markUnavailable, neutralHost, runLocked, supersede]);
  useEffect(() => {
    if (!neutralHost) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== ANONYMOUS_DRAFT_KEY && event.key !== null) return;
      const storage = getAnonymousDraftStorage();
      if (event.storageArea && event.storageArea !== storage) { try { if (event.storageArea === globalThis.sessionStorage) return; } catch {} if (storage) return; }
      if (event.newValue === null) { terminalInvalidation.current = true; offerRequired.current = false; invalidated.current = true; }
      args.onExternalChange?.();
      if (!storage) return void markUnavailable();
      if (localWrites.current) return;
      invalidated.current = true;
      void runReconcile((current, now) => current() ? readAnonymousDraft(storage, now) : null).then(({ current, result }) => {
        if (!current) return;
        if (result.status === 'unavailable' || !result.value) markUnavailable();
        else applyRead(result.value, true);
      });
    };
    addEventListener('storage', onStorage); return () => removeEventListener('storage', onStorage);
  }, [applyRead, args.onExternalChange, markUnavailable, neutralHost, runReconcile]);
  useEffect(() => { // NOSONAR -- the cohesive recovery state machine preserves atomic race ordering.
    if (!args.allowWrites || !neutralHost || !ready || activeCopyCurrent || copyCurrent || offer || interaction.current || terminalInvalidation.current || (invalidated.current && !reconciliation.current) || pending) return;
    if (args.activeId && args.lifecycleState === 'saved' && knownRecord.current && recordFingerprint(knownRecord.current) !== currentFingerprint) { setOffer(knownRecord.current); setState('conflict'); return; }
    const snapshot = args.category ? createAnonymousDraftSnapshot(args.category, args.draft, args.step) : null;
    if (!snapshot) { supersede(); if (args.category) { setEnabled(false); } setOffer(null); if (!reconciliation.current) { setState(knownRecord.current ? 'retained' : 'idle'); } return; }
    if (suppression.current) {
      const { from, to } = suppression.current;
      if (currentFingerprint === to) { suppression.current = null; return; }
      if (currentFingerprint === from && from !== to) return;
      suppression.current = null;
    }
    if (reconciliation.current) {
      void runLocked((current, now) => current() ? readAnonymousDraft(getAnonymousDraftStorage(), now) : null).then(({ current, result }) => { if (!current) { return; } if (result.status === 'unavailable' || !result.value) { return markUnavailable(); } const value = result.value; if (value.status === 'available' && offerRequired.current) { applyRead(value); } else if (value.status === 'none' || (value.status === 'available' && knownRecord.current && sameAnonymousDraftRecord(value.record, knownRecord.current))) { reconciliation.current = false; invalidated.current = false; if (value.status === 'available') { knownRecord.current = value.record; } else { clearRecords(); } setEnabled(true); setOffer(null); setState('idle'); setRetry(count => count + 1); } else { applyRead(value, true); } });
      return;
    }
    const expected = knownRecord.current, now = captureTime(); if (now === null) return markUnavailable();
    setState(value => value === 'saved' ? 'idle' : value);
    localWrites.current += 1;
    void runLocked((current, executionNow) => {
      if (!current()) return null;
      const value = writeAnonymousDraft(getAnonymousDraftStorage(), snapshot, expected, now, executionNow);
      if (value.status === 'saved') writtenRecord.current = value.record;
      return value;
    }, currentContext).then(({ current, result }) => {
      if (!current) return;
      if (result.status === 'unavailable') return markUnavailable();
      if (!result.value) return;
      if (result.value.status === 'invalid') return markUnavailable(false);
      if (result.value.status === 'unavailable') return markUnavailable();
      setEnabled(true);
      const value = result.value;
      if (value.status === 'saved') { terminalInvalidation.current = false; offerRequired.current = false; invalidated.current = false; knownRecord.current = value.record; setOffer(null); setState('saved'); }
      else if (value.status === 'conflict') { offerRequired.current = true; knownRecord.current = value.record; setOffer(value.record); setState('conflict'); }
      else { invalidated.current = true; if (expected) markRetained(); else markUnavailable(); }
    }).finally(() => { localWrites.current -= 1; });
  }, [activeCopyCurrent, applyRead, args.allowWrites, args.category, args.draft, args.step, clearRecords, copyCurrent, currentContext, currentFingerprint, markUnavailable, neutralHost, offer, pending, ready, retry, runLocked, supersede]);
  useEffect(() => {
    const previous = previousLifecycle.current; previousLifecycle.current = args.lifecycleState;
    if (previous !== 'saving' && args.lifecycleState === 'saving') {
      promotionFingerprint.current = !offer && state !== 'conflict' ? { observed: new Set([currentFingerprint]), source: currentFingerprint, targetId: null } : null;
      return;
    }
    if (previous === 'saving' && args.lifecycleState === 'saving') {
      promotionFingerprint.current?.observed.add(currentFingerprint);
      return;
    }
    if (previous === 'saving' && args.lifecycleState !== 'saving' && args.lifecycleState !== 'saved') { promotionFingerprint.current = null; return; }
    if (previous !== 'saving' || args.lifecycleState !== 'saved' || !args.activeId) return;
    void (async () => { // NOSONAR -- promotion outcomes remain in one contract-bound transition.
      const activePromotion = promotionFingerprint.current, promotedId = args.activeId; if (!activePromotion) { return; } activePromotion.targetId = promotedId;
      const savedFingerprint = acknowledgedFingerprint(activePromotion, args.activeFingerprint, currentFingerprint), serverMismatch = args.activeFingerprint !== savedFingerprint;
      const orderingNow = captureTime(); if (orderingNow === null) { if (promotionFingerprint.current === activePromotion) { promotionFingerprint.current = null; } return markUnavailable(); }
      const output = await runLocked((current, executionNow) => {
        if (!current() || activeIdRef.current !== promotedId) { return null; } const storage = getAnonymousDraftStorage(), stored = readAnonymousDraft(storage, executionNow), latest = currentSnapshotRef.current;
        if (stored.status !== 'available') return stored;
        const matchesReceipt = recordFingerprint(stored.record) === savedFingerprint;
        const latestMatches = latest && recordFingerprint(latest) === savedFingerprint;
        // A storage event can match a temporary edit without ever offering that revision.
        const shown = offeredRecord.current;
        const written = writtenRecord.current;
        const canRetirePredecessor = latestMatches && !offerRequired.current && (
          (shown && sameAnonymousDraftRecord(stored.record, shown)) ||
          (written && sameAnonymousDraftRecord(stored.record, written))
        );
        if (serverMismatch || (!matchesReceipt && !canRetirePredecessor)) {
          return { status: 'changed' as const, record: stored.record };
        }
        if (matchesReceipt && latest && !latestMatches && args.allowWrites) {
          const value = writeAnonymousDraft(storage, latest, stored.record, orderingNow, executionNow);
          if (value.status === 'saved') writtenRecord.current = value.record;
          return value;
        }
        return removeAnonymousDraft(storage, stored.record, executionNow);
      }); if (promotionFingerprint.current === activePromotion) promotionFingerprint.current = null;
      if (!output.current || activeIdRef.current !== promotedId) return;
      if (output.result.status === 'unavailable' || !output.result.value || output.result.value.status === 'unavailable') return knownRecord.current ? markRetained() : markUnavailable();
      if (output.result.value.status === 'invalid') return markUnavailable(false);
      const value = output.result.value;
      if (value.status === 'changed' || value.status === 'conflict') { offerRequired.current = true; knownRecord.current = value.record; setOffer(value.record); setState('conflict'); }
      else if (value.status === 'saved') { offerRequired.current = false; knownRecord.current = value.record; setOffer(null); setState('saved'); }
      else if (value.status === 'stale') { invalidated.current = true; if (knownRecord.current) markRetained(); else markUnavailable(); }
      else { offerRequired.current = false; clearRecords(); setOffer(null); setState('secure'); }
    })();
  }, [args.activeFingerprint, args.activeId, args.allowWrites, args.lifecycleState, clearRecords, currentFingerprint, markRetained, markUnavailable, offer, runLocked, state]);
  // prettier-ignore
  const clearDeviceCopy = useCallback(async () => { if (!neutralHost) { return true; } const expected = offer ?? knownRecord.current; const output = await runLocked((current, executionNow) => { if (!current()) { return null; } if (expected) { return removeAnonymousDraft(getAnonymousDraftStorage(), expected, executionNow); } const value = readAnonymousDraft(getAnonymousDraftStorage(), executionNow); return value.status === 'available' ? { status: 'changed' as const, record: value.record } : value; }, currentContext); if (!output.current) { return false; } if (output.result.status === 'unavailable' || !output.result.value) { if (expected) { markRetained(); } else { markUnavailable(); } return false; } const value = output.result.value; if (value.status === 'invalid') { markUnavailable(false); return false; } if (value.status === 'unavailable') { if (expected) { markRetained(); } else { markUnavailable(); } return false; } if (value.status === 'changed') { offerRequired.current = true; knownRecord.current = value.record; setOffer(value.record); setState('conflict'); return false; } terminalInvalidation.current = false; offerRequired.current = false; invalidated.current = false; reconciliation.current = false; promotionFingerprint.current = null; clearRecords(); setEnabled(true); setOffer(null); return true; }, [clearRecords, currentContext, markRetained, markUnavailable, neutralHost, offer, runLocked]);
  const clearBeforeReset = useCallback(async () => {
    if (pending || actionBusy.current) { return false; } actionBusy.current = true; setBusy(true);
    try { if (!(await clearDeviceCopy())) { return false; } invalidated.current = false; suppression.current = { from: currentFingerprint, to: resetFingerprint }; setState('discarded'); return true; }
    finally { actionBusy.current = false; setBusy(false); }
  }, [clearDeviceCopy, currentFingerprint, pending, resetFingerprint]);
  // prettier-ignore
  const discard = useCallback(() => {
    if (pending || actionBusy.current) return;
    const ownerGeneration = generation.current, ownerContext = currentContextRef.current, expected = offer ?? knownRecord.current;
    interaction.current = true; actionBusy.current = true; setBusy(true);
    void (async () => {
      await args.onReset(async () => {
        if (!mounted.current || generation.current !== ownerGeneration || currentContextRef.current !== ownerContext) return false;
        if (!(await clearDeviceCopy())) return false;
        invalidated.current = false; suppression.current = { from: currentFingerprint, to: resetFingerprint }; setState('discarded');
        return true;
      });
    })().catch(() => {
      if (!mounted.current || generation.current !== ownerGeneration || currentContextRef.current !== ownerContext || terminalInvalidation.current) return;
      const latest = readAnonymousDraft(getAnonymousDraftStorage());
      if (expected && latest.status === 'available' && sameAnonymousDraftRecord(latest.record, expected)) markRetained();
    }).finally(() => { interaction.current = false; actionBusy.current = false; if (mounted.current) setBusy(false); });
  }, [args.onReset, clearDeviceCopy, currentFingerprint, markRetained, offer, pending, resetFingerprint]);
  // Restores the exact offered record after its own accepted reset, in unchanged await/guard order.
  const restoreOffered = useCallback(async (record: AnonymousDraftRecord) => {
    const ownerGeneration = generation.current;
    // A restoration reset returns its own accepted-reset lease; generic callers keep onReset.
    const lease = args.onRestoreReset ? await args.onRestoreReset() : undefined;
    const reset = lease === undefined ? await args.onReset() : lease !== null;
    if (reset === false || !mounted.current || generation.current !== ownerGeneration || terminalInvalidation.current) return;
    const latest = readAnonymousDraft(getAnonymousDraftStorage());
    if (latest.status !== 'available' || !sameAnonymousDraftRecord(latest.record, record)) {
      applyRead(latest, true);
      return;
    }
    // A refused completion adopts nothing and keeps this offer for a deliberate retry.
    const restored = lease ? args.onRestore(latest.record, lease) : args.onRestore(latest.record);
    if (restored === false) return;
    offerRequired.current = false; invalidated.current = false; knownRecord.current = latest.record;
    suppression.current = { from: currentFingerprint, to: recordFingerprint(latest.record) };
    setOffer(null); setState('saved');
  }, [applyRead, args.onReset, args.onRestore, args.onRestoreReset, currentFingerprint]);
  const resume = useCallback(() => {
    if (pending || actionBusy.current || !offer) return;
    const failureGeneration = generation.current + 1, failureContext = currentContextRef.current;
    interaction.current = true; actionBusy.current = true; setBusy(true);
    void runLocked((current, now) => current() ? readAnonymousDraft(getAnonymousDraftStorage(), now) : null, currentContext).then(async ({ current, result }) => {
      if (!current) return;
      if (result.status === 'unavailable' || !result.value || result.value.status === 'unavailable') return markUnavailable();
      if (result.value.status === 'invalid') return markUnavailable(false);
      if (result.value.status === 'none') { terminalInvalidation.current = true; invalidated.current = true; clearRecords(); setEnabled(false); setOffer(null); setState('discarded'); }
      else if (!sameAnonymousDraftRecord(result.value.record, offer)) { offerRequired.current = true; knownRecord.current = result.value.record; setOffer(result.value.record); setState('conflict'); }
      else await restoreOffered(result.value.record);
    }).catch(() => {
      if (!mounted.current || generation.current !== failureGeneration || currentContextRef.current !== failureContext || terminalInvalidation.current) return;
      const latest = readAnonymousDraft(getAnonymousDraftStorage());
      if (latest.status === 'available' && sameAnonymousDraftRecord(latest.record, offer)) markRetained();
    }).finally(() => { interaction.current = false; actionBusy.current = false; if (mounted.current) setBusy(false); });
  }, [clearRecords, currentContext, markRetained, markUnavailable, offer, pending, restoreOffered, runLocked]);
  return { busy, clearBeforeReset, clearDeviceCopy, discard, enabled: enabled && args.allowWrites, neutralHost, offer, pending: pending || busy, ready, resume, state };
}
