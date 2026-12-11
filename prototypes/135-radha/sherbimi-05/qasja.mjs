// The browser-only member/case gate for the existing synthetic Skopje pilot.
import { hasPilotMemberSession } from '../sherbimet-nav.mjs?v=11';

export function memberCase(query = new URLSearchParams(location.search)) {
  try {
    if (!hasPilotMemberSession()) return null;
    const trial = window.RadhaImportTrial;
    const matrix = window.RadhaMatrix;
    const credential = trial?.credential();
    if (!/^[0-9a-f]{64}$/.test(credential?.proof ?? '') ||
        !/^[0-9a-f]{32}$/.test(credential?.salt ?? '')) return null;
    const context = matrix.getCtx();
    if (context.role !== 'member' || context.key !== 'arta' || context.tenantId !== 'tenant_mk') return null;

    const refs = query.getAll('ref');
    const ref = refs.length === 0 ? trial.fixture.ref : refs[0];
    return refs.length <= 1 && ref === trial.fixture.ref && matrix.checkAccess('member', ref, context).allowed
      ? { ref }
      : null;
  } catch {
    return null;
  }
}
