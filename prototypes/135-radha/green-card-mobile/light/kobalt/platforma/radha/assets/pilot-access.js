/* Browser-only authentication for the synthetic Group 2 import and invite trial. */
(function () {
  'use strict';

  const RESET_KEY = 'radha-shkup-fable-import-reset-v1';
  const RESET_INBOX = 'radha-shkup-fable-import-reset-inbox';
  const SESSION = 'radha-shkup-fable-import-session';
  const VONESA_SCOPE = 'radha-trial:vonesa:session';
  const VONESA_DRAFT = 'radha-trial:vonesa:draft:';
  const TERMS = '3.2';
  const PRIVACY = '2.1';
  const REVIEW = new Set(['rishikim', 'sherbim-kod', 'shitje', 'publik']);
  const resumeViews = {
    'member-home': ['turn', 'cases', 'help', 'membership', 'messages'],
    'member-case': ['yours', 'upload', 'ours', 'messages', 'no-document'],
    'member-documents': ['case', 'proof'],
    'member-account': ['membership', 'correction', 'rights'],
  };

  function resumeQuery(options) {
    const page = options.get('resumePage');
    const view = options.get('resumeView');
    const refs = options.getAll('resumeRef');
    if (options.getAll('resumePage').length !== 1 || options.getAll('resumeView').length !== 1 ||
        !Object.hasOwn(resumeViews, page) || !resumeViews[page].includes(view) || refs.length > 1) return null;
    const hasCase = page === 'member-case' || page === 'member-documents';
    if (refs.length && (!hasCase || !/^CLM-MK-\d{4}-\d{6}$/.test(refs[0]))) return null;
    return { page, view, ref: refs[0] };
  }

  function resumeSignIn(page, view, ref) {
    const extra = { resumePage: page, resumeView: view };
    if (ref && (page === 'member-case' || page === 'member-documents')) extra.resumeRef = ref;
    return href('member-join.html', 'signin', resumeQuery(new URLSearchParams(extra)) ? extra : {});
  }


  function trial() {
    if (!window.RadhaImportTrial) throw new Error('Group 2 fixture store unavailable');
    return window.RadhaImportTrial;
  }

  function isPilot(params) {
    const scenario = params.getAll('skenar');
    return params.has('pilot') || scenario.length !== 1 || !REVIEW.has(scenario[0]);
  }

  function href(page, state, extra) {
    const requested = new URLSearchParams(location.search).get('loc');
    const preferred = ['sr', 'sr-Latn'].includes(requested) ? 'sr' : window.Radha?.locale || 'sq';
    const query = new URLSearchParams({ pilot: 'shkup', loc: preferred });
    Object.entries(extra || {}).forEach(([key, value]) => query.set(key, value));
    return page + '?' + query + (state ? '#' + state : '');
  }

  function randomKey() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function digest(password, salt) {
    const proof = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + password));
    return Array.from(new Uint8Array(proof), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function createCredential(password) {
    const salt = randomKey();
    return { salt, proof: await digest(password, salt) };
  }

  function deliveredInvite() {
    return trial().deliveredInvite();
  }

  function inviteState(token) {
    return token ? trial().inviteState(token) : 'lost';
  }

  async function activate(token, password) {
    if (inviteState(token) !== 'activate') return false;
    const credential = await createCredential(password);
    const accepted = { terms: TERMS, privacy: PRIVACY, at: new Date().toISOString() };
    return trial().commitActivation(token, { credential, accepted });
  }

  async function signIn(email, password) {
    const account = trial();
    if (email.trim().toLowerCase() !== account.fixture.email) return false;
    const credential = account.credential();
    if (!credential || typeof credential.salt !== 'string') return false;
    const proof = await digest(password, credential.salt);
    return proof === credential.proof && account.credential()?.proof === proof;
  }

  function readReset() {
    const value = JSON.parse(localStorage.getItem(RESET_KEY) || 'null');
    if (value === null) return null;
    if (typeof value.token !== 'string' || typeof value.expectedProof !== 'string' || !Number.isFinite(value.expiresAt)) {
      throw new Error('Invalid Group 2 reset record');
    }
    return value;
  }

  function requestReset(email) {
    const account = trial();
    sessionStorage.removeItem(RESET_INBOX);
    if (email.trim().toLowerCase() !== account.fixture.email) return;
    const credential = account.credential();
    if (!credential) return;
    const token = 'prove-reset-import-' + randomKey();
    const value = JSON.stringify({ token, expectedProof: credential.proof, expiresAt: Date.now() + 60 * 60 * 1000 });
    localStorage.setItem(RESET_KEY, value);
    if (localStorage.getItem(RESET_KEY) !== value) throw new Error('Group 2 reset request not confirmed');
    sessionStorage.setItem(RESET_INBOX, token);
  }

  function inboxToken() {
    const token = sessionStorage.getItem(RESET_INBOX);
    return token && resetState(token) === 'reset' ? token : null;
  }

  function resetState(token) {
    if (!token) return 'invalid';
    if (token === 'prove-reset-import-skaduar') return 'expired';
    const reset = readReset();
    if (!reset || reset.token !== token) return 'invalid';
    const credential = trial().credential();
    if (!credential) return 'invalid';
    if (credential.proof !== reset.expectedProof) return 'used';
    return Date.now() >= reset.expiresAt ? 'expired' : 'reset';
  }

  async function resetPassword(token, password) {
    if (resetState(token) !== 'reset') return false;
    const { expectedProof } = readReset();
    const credential = await createCredential(password);
    if (resetState(token) !== 'reset') return false;
    return trial().replaceCredential(expectedProof, credential);
  }

  function clearVonesaDraft() {
    const scope = sessionStorage.getItem(VONESA_SCOPE);
    if (scope) sessionStorage.removeItem(VONESA_DRAFT + scope);
    sessionStorage.removeItem('radha-trial:vonesa:v1');
    sessionStorage.removeItem(VONESA_SCOPE);
  }

  function memberHref(firstUse) {
    if (!trial().credential()) throw new Error('Group 2 credential unavailable');
    sessionStorage.setItem(SESSION, firstUse ? 'activated' : 'signed-in');
    try {
      clearVonesaDraft();
      sessionStorage.setItem(VONESA_SCOPE, randomKey());
    } catch { /* Browser storage availability must not add a VONESA dependency to sign-in. */ }
    window.RadhaMatrix?.setProfile('arta');
    const resume = !firstUse && resumeQuery(new URLSearchParams(location.search));
    if (resume) return href(resume.page + '.html', resume.view, resume.ref ? { ref: resume.ref } : {});
    return href('member-home.html', firstUse ? 'invited' : 'turn');
  }

  window.RadhaPilotAccess = Object.freeze({
    TERMS, PRIVACY, isPilot, href, deliveredInvite, inviteState, activate, signIn,
    requestReset, inboxToken, resetState, resetPassword, memberHref, resumeSignIn
  });
})();
