// Performance rehearsal: limits, percentiles and the verdict. Pure: no browser, clock or file access.
import { JOURNEYS, TENANTS } from './journeys.mjs';

/** Owner's answer of 2026-11-23 (docs/engineering/DIRECTION.md, WP-17), in milliseconds. */
export const LIMITS = Object.freeze({
  firstByte: 800,
  largestPaint: 2_500,
  interaction: 200,
  keyAction: 1_500,
});
export const BINDING_SESSIONS = 13;
export const BINDING_WAVES = 10;

/** Nearest rank: the sorted sample at position ceil(0.75 n). No samples, no value. */
export function percentile75(samples) {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((left, right) => left - right);
  return sorted[Math.ceil(0.75 * sorted.length) - 1];
}

/**
 * One row per journey, tenant and measure. `expected` names every row that must exist, so a journey
 * that never ran shows a count of zero and fails instead of being left out.
 */
export function summarise(samples, expected) {
  return expected.map(({ journey, tenant, measure, count }) => {
    const values = samples
      .filter(row => row.journey === journey && row.tenant === tenant && row.measure === measure)
      .map(row => row.value);
    const p75 = percentile75(values);
    const complete = values.length >= count;
    return {
      journey,
      tenant,
      measure,
      samples: values.length,
      expected: count,
      p75: p75 === null ? null : Math.round(p75),
      limit: LIMITS[measure],
      passed: complete && p75 !== null && p75 <= LIMITS[measure],
    };
  });
}

/** All sessions were active at one time: the latest start is before the earliest finish. */
export function commonInterval(spans) {
  if (spans.length === 0) return 0;
  const latestStart = Math.max(...spans.map(span => span.startedAt));
  const earliestFinish = Math.min(...spans.map(span => span.finishedAt));
  return Math.max(0, earliestFinish - latestStart);
}

/** Journeys that the rows of a run do not cover with every measure, for each tenant. */
function uncovered(rows) {
  return JOURNEYS.flatMap(({ name, measures }) =>
    TENANTS.filter(tenant => {
      const own = rows.filter(row => row.journey === name && row.tenant === tenant);
      return !measures.every(measure => own.some(row => row.measure === measure));
    }).map(tenant => `${name} ${tenant}`)
  );
}

/**
 * A run on a local or incomplete setup is a TRIAL: it shows that the tool works and where time goes,
 * and it can never close the gate line. `passed` says whether the limits held in this run.
 */
export function judgeRun(run) {
  const { rows, failures, hung, serverTimeouts, waves, sessions, hosted, notRun } = run;
  const reasons = [];
  const slow = rows.filter(row => !row.passed);
  if (rows.length === 0) reasons.push('nothing was measured');
  if (slow.length > 0) reasons.push(`${slow.length} measure(s) over the limit or incomplete`);
  if (failures.length > 0) reasons.push(`${failures.length} action(s) did not complete`);
  if (hung > 0) reasons.push(`${hung} request(s) never ended`);
  if (serverTimeouts > 0) reasons.push(`${serverTimeouts} server time-out(s)`);
  if (waves.some(wave => wave.commonMilliseconds <= 0))
    reasons.push('the sessions did not overlap');
  const missing = [];
  if (!hosted) missing.push('not the hosted staging door');
  if (sessions < BINDING_SESSIONS) missing.push(`${sessions} of ${BINDING_SESSIONS} sessions`);
  const real = waves.filter(wave => wave.commonMilliseconds > 0).length;
  if (real < BINDING_WAVES) missing.push(`${real} of ${BINDING_WAVES} waves with all sessions`);
  if (notRun.length > 0) missing.push(`not run: ${notRun.join(', ')}`);
  const absent = uncovered(rows);
  if (absent.length > 0) missing.push(`not covered: ${absent.join(', ')}`);
  return {
    class: missing.length === 0 ? 'BINDING' : 'TRIAL',
    trialBecause: missing,
    passed: reasons.length === 0,
    reasons,
  };
}
