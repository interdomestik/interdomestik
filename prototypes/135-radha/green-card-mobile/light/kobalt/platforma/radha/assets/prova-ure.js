/* Ura e provës (Radha B). Vepron vetëm kur faqja është hapur brenda kornizës së prova-hyrja.html.
   - Raporton te faqja mëmë ku ndodhet faqja (emri, gjendja, lidhjet), që prova të shohë ku mbërriti një degë.
   - Pranon komanda (plotëso, dërgo, kliko) vetëm kur adresa ka parametrin «prova».
   Nuk lexon dhe nuk dërgon asgjë jashtë shfletuesit: postMessage shkon vetëm te dritarja mëmë. */
(function () {
  'use strict';
  if (window.parent === window) return;
  var Q = new URLSearchParams(location.search);
  var RUN = Q.get('prova');

  function snapshot(kind) {
    var main = document.getElementById('main') || document.body;
    var h = document.getElementById('h') || main.querySelector('h1');
    var alertBox = main.querySelector('[role="alert"]');
    return {
      radhaProva: true, kind: kind, run: RUN,
      page: location.pathname.split('/').pop(), search: location.search, hash: location.hash.slice(1),
      view: document.body.dataset.view || '', state: document.body.dataset.state || '',
      scenario: document.body.dataset.scenario || '',
      title: h ? h.textContent.trim() : '',
      alert: alertBox ? alertBox.textContent.trim() : '',
      links: Array.prototype.map.call(main.querySelectorAll('a[href]'), function (a) { return a.getAttribute('href'); }),
      forms: Array.prototype.map.call(main.querySelectorAll('form[id]'), function (f) { return f.id; }),
      fields: Array.prototype.map.call(main.querySelectorAll('input[id]'), function (i) { return i.id; })
    };
  }
  function report(kind) { window.parent.postMessage(snapshot(kind), '*'); }

  window.addEventListener('hashchange', function () { setTimeout(function () { report('hash'); }, 40); });

  if (RUN) {
    window.addEventListener('message', function (e) {
      var d = e.data;
      if (e.source !== window.parent || !d || !d.radhaProvaCmd) return;
      var el;
      if (d.radhaProvaCmd === 'set') {
        el = document.getElementById(d.id);
        if (el) { el.value = d.value; el.dispatchEvent(new Event('input', { bubbles: true })); }
      } else if (d.radhaProvaCmd === 'submit') {
        el = document.getElementById(d.id);
        if (el) el.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      } else if (d.radhaProvaCmd === 'click') {
        el = document.querySelector(d.selector);
        if (el) el.click();
      } else if (d.radhaProvaCmd === 'hash') {
        location.hash = d.value;
      }
      setTimeout(function () { report(el || d.radhaProvaCmd === 'hash' || d.radhaProvaCmd === 'look' ? 'after' : 'missing'); }, 60);
    });
  }

  report('ready');
})();
