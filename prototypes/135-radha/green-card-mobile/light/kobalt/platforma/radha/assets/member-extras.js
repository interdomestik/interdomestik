(function () {
  'use strict';

  const byId = id => document.getElementById(id);
  const screens = ['policat', 'ngarko', 'diaspora'];
  const maxUploadBytes = 15_000_000;
  const policyTypes = new Set(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
  const policyFile = byId('policy-file');
  const policyList = byId('policy-list');
  const policyForm = byId('policy-form');
  let savedMessage = '';
  let activeMemberKey = null;
  let policyDb;
  let walletRender = 0;

  function memberPolicyKey() {
    const profile = window.RadhaMatrix.getCtx();
    if (profile.role !== 'member' || !profile.tenantId || !profile.userId) return null;
    return 'radha-policies:' + encodeURIComponent(profile.tenantId) + ':' + encodeURIComponent(profile.userId);
  }

  function readPolicies(key) {
    const names = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(names) || !names.every(name => typeof name === 'string' && name.trim())) {
      throw new Error('Invalid policy wallet');
    }
    return names;
  }

  function showMessage(element, message) {
    element.textContent = message;
    element.hidden = !message;
  }

  function openPolicyDb() {
    if (!policyDb) {
      policyDb = new Promise((resolve, reject) => {
        const request = indexedDB.open('radha-policy-wallet', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('files');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }).catch(error => {
        policyDb = null;
        throw error;
      });
    }
    return policyDb;
  }

  async function policyTransaction(mode, action) {
    const db = await openPolicyDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('files', mode);
      const request = action(tx.objectStore('files'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || request.error);
    });
  }

  function listFiles(key) {
    const prefix = key + ':';
    return policyTransaction('readonly', store => store.getAll(IDBKeyRange.bound(prefix, prefix + '\uffff')));
  }

  function fileRow(name, stored, key) {
    const row = document.createElement('li');
    row.className = 'card flow';
    const fileName = document.createElement('h2');
    fileName.textContent = name;
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = stored ? 'Kopje e ruajtur në këtë shfletues.' : 'U ruajt vetëm emri. Mund ta shtoni skedarin përsëri për të mbajtur një kopje.';
    row.append(fileName, note);
    if (stored) {
      const download = document.createElement('button');
      download.type = 'button';
      download.className = 'btn btn-s';
      download.dataset.policyDownload = stored.id;
      download.textContent = 'Shkarko policën';
      download.setAttribute('aria-label', 'Shkarko policën ' + name);
      download.onclick = async () => {
        const feedback = byId('policy-download-result');
        if (memberPolicyKey() !== key) return;
        download.disabled = true;
        showMessage(feedback, '');
        try {
          const record = await policyTransaction('readonly', store => store.get(key + ':' + stored.id));
          if (memberPolicyKey() !== key) return;
          if (!record?.blob) throw new Error('Dokumenti nuk u gjet');
          const url = URL.createObjectURL(record.blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = record.name;
          document.body.append(link);
          try { link.click(); } finally { link.remove(); }
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          showMessage(feedback, 'Shkarkimi nisi: ' + record.name);
        } catch (_) {
          if (memberPolicyKey() === key) showMessage(feedback, 'Shkarkimi nuk nisi. Provoni përsëri.');
        } finally { download.disabled = false; }
      };
      row.append(download);
    }
    return row;
  }

  async function renderPolicies(key) {
    const render = ++walletRender;
    const readError = byId('policy-wallet-error');
    const empty = byId('policy-empty');
    policyList.replaceChildren();
    policyList.hidden = true;
    empty.hidden = true;
    readError.hidden = true;
    showMessage(byId('policy-save-result'), savedMessage);
    showMessage(byId('policy-download-result'), '');
    savedMessage = '';

    let files = [];
    let legacy = [];
    let unreadable = false;
    try { legacy = readPolicies(key); } catch (_) { unreadable = true; }
    try { files = await listFiles(key); } catch (_) { unreadable = true; }
    if (render !== walletRender || key !== activeMemberKey || memberPolicyKey() !== key) return;
    readError.hidden = !unreadable;
    const names = new Set(files.map(record => record.name));
    for (const record of files) policyList.append(fileRow(record.name, record, key));
    for (const name of legacy) if (!names.has(name)) {
      policyList.append(fileRow(name));
      names.add(name);
    }
    const hasEntries = policyList.childElementCount > 0;
    empty.hidden = hasEntries || !readError.hidden;
    policyList.hidden = !hasEntries;
  }

  function fileProblem(file) {
    if (!file || !file.name.trim()) return 'Zgjidhni skedarin e policës.';
    const validExtension = /\.(?:pdf|jpe?g|png|webp)$/i.test(file.name);
    const inferredType = !file.type || file.type === 'application/octet-stream';
    if (!validExtension || (!inferredType && !policyTypes.has(file.type))) {
      return 'Zgjidhni një PDF ose një imazh JPEG, PNG apo WebP.';
    }
    if (!file.size) return 'Skedari është bosh. Zgjidhni një skedar tjetër.';
    if (file.size > maxUploadBytes) return 'Skedari është më i madh se 15 MB.';
    return '';
  }

  function setFileError(message) {
    showMessage(byId('policy-file-error'), message);
    if (message) policyFile.setAttribute('aria-invalid', 'true');
    else policyFile.removeAttribute('aria-invalid');
  }

  policyFile.addEventListener('change', () => {
    setFileError('');
    showMessage(byId('policy-save-error'), '');
  });

  policyForm.addEventListener('submit', async event => {
    event.preventDefault();
    const key = memberPolicyKey();
    if (key !== activeMemberKey || !key) {
      showMessage(byId('policy-save-error'), 'Profili ndryshoi. Hapeni sërish këtë pamje para se të ruani.');
      return;
    }
    const file = policyFile.files[0];
    const problem = fileProblem(file);
    setFileError(problem);
    showMessage(byId('policy-save-error'), '');
    if (problem) {
      policyFile.focus();
      return;
    }
    const submit = policyForm.querySelector('[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const bytes = await file.arrayBuffer();
      if (key !== activeMemberKey || key !== memberPolicyKey()) return;
      const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), value => value.toString(16).padStart(2, '0')).join('');
      const record = { id, name: file.name, blob: new Blob([bytes], { type: file.type }) };
      await policyTransaction('readwrite', store => store.add(record, key + ':' + id));
      if (key !== activeMemberKey || key !== memberPolicyKey()) return;
      savedMessage = 'Polica u ruajt: ' + file.name;
      policyForm.reset();
      location.hash = 'policat';
    } catch (_) {
      if (key === activeMemberKey) showMessage(byId('policy-save-error'), 'Polica nuk u ruajt. Skedari mbetet i zgjedhur. Kontrolloni ruajtjen lokale dhe riprovoni.');
    } finally { submit.disabled = false; }
  });

  const countries = new Map(Object.entries({
    AL: 'Shqipëri', AT: 'Austri', BE: 'Belgjikë', CH: 'Zvicër', CZ: 'Çeki',
    DE: 'Gjermani', DK: 'Danimarkë', ES: 'Spanjë', FR: 'Francë', HU: 'Hungari',
    IE: 'Irlandë', IT: 'Itali', MK: 'Maqedoni e Veriut', NL: 'Holandë', NO: 'Norvegji',
    PL: 'Poloni', PT: 'Portugali', RO: 'Rumani', SE: 'Suedi', XK: 'Kosovë'
  }));
  const policeNumbers = new Map([['DE', '110'], ['CH', '117'], ['AT', '133'], ['IT', '113']]);
  const maxTransitCountries = 12;
  const country = byId('diaspora-country');
  const origin = byId('diaspora-origin');
  const destination = byId('diaspora-destination');
  const transit = byId('diaspora-transit');
  const addTransit = byId('diaspora-add-transit');
  const transitList = byId('diaspora-transit-list');
  const corridorError = byId('diaspora-corridor-error');
  let stops = [];

  for (const select of [origin, destination, transit]) {
    select.add(new Option('Zgjidhni shtetin', ''));
    for (const [code, label] of [...countries].sort((a, b) => a[1].localeCompare(b[1], 'sq'))) {
      select.add(new Option(label, code));
    }
  }

  function updateUrl(params) {
    const url = new URL(location.href);
    url.search = params.toString();
    if (url.href !== location.href) history.pushState(null, '', url);
  }

  function renderCountry() {
    const code = country.value;
    const selected = policeNumbers.has(code);
    byId('diaspora-empty').hidden = selected;
    byId('diaspora-country-guide').hidden = !selected;
    if (!selected) return;
    byId('diaspora-selected-country').textContent = countries.get(code);
    byId('diaspora-police').textContent = policeNumbers.get(code);
  }

  country.addEventListener('change', () => {
    const params = new URLSearchParams(location.search);
    params.delete('country');
    if (country.value) params.set('country', country.value);
    updateUrl(params);
    renderCountry();
  });

  function renderStops() {
    transitList.replaceChildren();
    stops.forEach((code, index) => {
      const item = document.createElement('li');
      item.className = 'btn-row';
      const label = countries.get(code);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-s';
      button.textContent = 'Hiq ' + label;
      button.addEventListener('click', () => {
        stops.splice(index, 1);
        renderStops();
        const nextButton = transitList.children[index]?.querySelector('button');
        (nextButton || transit).focus();
      });
      item.append(button);
      transitList.append(item);
    });
    transitList.hidden = stops.length === 0;
    addTransit.disabled = !transit.value || stops.length === maxTransitCountries;
  }

  transit.addEventListener('change', renderStops);
  addTransit.addEventListener('click', () => {
    if (!countries.has(transit.value) || stops.length === maxTransitCountries) return;
    stops.push(transit.value);
    transit.value = '';
    renderStops();
    transit.focus();
  });

  function readCorridor(params) {
    const first = params.getAll('origin');
    const last = params.getAll('destination');
    const between = params.getAll('transit');
    const codes = [first[0], ...between, last[0]];
    if (first.length !== 1 || last.length !== 1
      || between.length > maxTransitCountries || !codes.every(code => countries.has(code))) {
      return null;
    }
    return { first: first[0], last: last[0], between, codes };
  }

  function restoreGuide() {
    clearCorridorError();
    const params = new URLSearchParams(location.search);
    const selected = params.getAll('country');
    const code = selected[0]?.toUpperCase();
    country.value = selected.length === 1 && policeNumbers.has(code) ? code : '';
    const corridor = readCorridor(params);
    if (!corridor && ['origin', 'destination', 'transit'].some(key => params.has(key))) {
      showMessage(corridorError, 'Itinerari në lidhje nuk mund të lexohet. Zgjidhni nisjen dhe destinacionin.');
    }
    origin.value = corridor?.first || '';
    destination.value = corridor?.last || '';
    stops = corridor?.between || [];
    transit.value = '';
    renderCountry();
    renderStops();
    byId('diaspora-corridor-summary').hidden = !corridor;
    byId('diaspora-corridor-value').textContent = corridor ? corridor.codes.map(code => countries.get(code)).join(' → ') : '';
  }

  function replaceCorridor(save) {
    const params = new URLSearchParams(location.search);
    for (const key of ['origin', 'destination', 'transit']) params.delete(key);
    if (save) {
      params.set('origin', origin.value);
      for (const code of stops) params.append('transit', code);
      params.set('destination', destination.value);
    }
    updateUrl(params);
    restoreGuide();
  }

  function clearCorridorError() {
    showMessage(corridorError, '');
    for (const field of [origin, destination]) field.removeAttribute('aria-invalid');
  }

  for (const field of [origin, destination]) field.addEventListener('change', clearCorridorError);
  byId('diaspora-corridor-form').addEventListener('submit', event => {
    event.preventDefault();
    clearCorridorError();
    const missing = [origin, destination].filter(field => !countries.has(field.value));
    if (missing.length) {
      for (const field of missing) field.setAttribute('aria-invalid', 'true');
      showMessage(corridorError, 'Zgjidhni shtetin e nisjes dhe të destinacionit.');
      missing[0].focus();
      return;
    }
    replaceCorridor(true);
  });

  byId('diaspora-clear-corridor').addEventListener('click', () => {
    clearCorridorError();
    replaceCorridor(false);
  });

  function renderScreen(focus = false) {
    const key = memberPolicyKey();
    if (activeMemberKey !== key) {
      activeMemberKey = key;
      savedMessage = '';
      policyForm.reset();
      setFileError('');
      showMessage(byId('policy-save-error'), '');
    }
    const requested = location.hash.slice(1);
    const state = screens.includes(requested) ? requested : 'policat';
    byId('member-extra-nav').hidden = !key;
    byId('member-extra-refused').hidden = Boolean(key);
    for (const screen of screens) byId(screen).hidden = !key || state !== screen;
    document.querySelectorAll('[data-extra-nav]').forEach(link => {
      if (link.dataset.extraNav === (state === 'ngarko' ? 'policat' : state)) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (key && state === 'policat') renderPolicies(key);
    else ++walletRender;
    if (key && state === 'diaspora') {
      const action = byId('diaspora-new-case');
      const ended = window.RadhaMember?.membershipEnded?.();
      action.href = ended ? 'member-account.html#membership' : 'member-intake.html?type=car#when';
      action.textContent = ended ? 'Shiko anëtarësinë' : 'Nis një kërkesë për aksident';
      restoreGuide();
    }
    const section = byId(key ? state : 'member-extra-refused');
    const heading = section.querySelector('h1');
    document.title = heading.textContent + ' · Radha (prototip)';
    if (focus) heading.focus();
  }

  window.addEventListener('hashchange', () => renderScreen(true));
  window.addEventListener('popstate', restoreGuide);
  window.RadhaRerender = renderScreen;
  renderScreen();
}());
