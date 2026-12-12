/* Shared service catalogue and release settings for the synthetic prototype. */
(function () {
  'use strict';
  const labels = {
    sq: ['Si mund t’ju asistojmë sot?', 'A mund ta paraqes kërkesën?', 'Hapat dhe afatet e kërkesës', 'Kam lëndime nga aksidenti', 'Dëmi në veturë dhe oferta', 'Kam një pasojë të përhershme', 'Asistencë e menjëhershme pas aksidentit', 'Më duhet një ekspert', 'Sa është zbritja ime?', 'Shqyrtimi gjyqësor', 'Dosja te avokati'],
    mk: ['Како можеме да ви асистираме денес?', 'Можам ли да поднесам барање?', 'Чекори и рокови за барањето', 'Имам повреди од незгодата', 'Штета на возилото и понуда', 'Имам трајна последица', 'Итна асистенција по незгода', 'Ми треба вештак', 'Колкав е мојот попуст?', 'Судско разгледување', 'Предметот кај адвокатот'],
    en: ['How can we assist you today?', 'Can I make a claim?', 'Claim steps and deadlines', 'I was injured in the accident', 'Vehicle damage and the offer', 'I have a permanent injury', 'Immediate assistance after an accident', 'I need an expert', 'How much is my discount?', 'Court review', 'Case handoff to counsel'],
    sr: ["Kako možemo da vam pomognemo danas?", "Mogu li da podnesem zahtev?", "Koraci i rokovi za zahtev", "Povređen sam u nezgodi", "Šteta na vozilu i ponuda", "Imam trajne posledice", "Hitna asistencija nakon nezgode", "Potreban mi je veštak", "Koliki je moj popust?", "Sudski pregled predmeta", "Predaja predmeta advokatu"],
  };

const names = [
  ['01', ['Baza', 'Основа', 'Basis', "Osnov"]],
  ['02', ['Procedura', 'Постапка', 'Procedure', "Postupak"]],
  ['03', ['Lëndimet', 'Повреди', 'Injuries', "Povrede"]],
  ['04', ['Vetura', 'Возило', 'Vehicle', "Vozilo"]],
  ['05', ['Invaliditeti', 'Инвалидитет', 'Invalidity', "Invaliditet"]],
  ['06', ['Asistenca', 'Асистенција', 'Assistance', "Asistencija"]],
  ['07', ['Eksperti', 'Вештак', 'Expert', "Veštak"]],
  ['08', ['Zbritja', 'Попуст', 'Discount', "Popust"]],
  ['09', ['Gjykata', 'Суд', 'Court', "Sud"]],
  ['10', ['Avokati', 'Адвокат', 'Lawyer', "Advokat"]],
];

  const statusCopy = {
    sq: { unavailable: 'I padisponueshëm në pilot', neutralUnavailable: 'Shërbimi nuk është i disponueshëm', medical: 'Ky shërbim hapet pas miratimit mjekësor.', later: 'Ky shërbim kërkon miratim më vete para hapjes.', contact: 'Kontakto zyrën', help: 'Kthehu te Asistenca', themes: ['Tema e errët', 'Tema e çelët'], guidance: 'Prototip me të dhëna sintetike.' },
    mk: { unavailable: 'Недостапна во пилотот', neutralUnavailable: 'Услугата не е достапна', medical: 'Оваа услуга се отвора по медицинско одобрување.', later: 'За оваа услуга е потребно посебно одобрување пред отворање.', contact: 'Контактирајте ја канцеларијата', help: 'Назад до Асистенција', themes: ['Темна тема', 'Светла тема'], guidance: 'Прототип со синтетички податоци.' },
    en: { unavailable: 'Unavailable in the pilot', neutralUnavailable: 'Service unavailable', medical: 'This service opens after medical approval.', later: 'This service needs separate approval before it opens.', contact: 'Contact the office', help: 'Back to Assistance', themes: ['Dark theme', 'Light theme'], guidance: 'Prototype with synthetic data.' },
    sr: { unavailable: "Nedostupno u pilotu", neutralUnavailable: "Usluga nije dostupna", medical: "Ova usluga se otvara nakon medicinskog odobrenja.", later: "Za otvaranje ove usluge potrebno je posebno odobrenje.", contact: "Obratite se kancelariji", help: "Nazad na Asistenciju", themes: ["Tamna tema", "Svetla tema"], guidance: "Prototip sa sintetičkim podacima." },
  };
  function hasSerbian(id) {
    return names.some(([service]) => service === id);
  }
  function release(params) {
    const is = (key, value) => params.getAll(key).length === 1 && params.get(key) === value;
    const publications = params.getAll('pub');
    const pub = publications.length > 1 ? 'contradictory' : publications[0];
    const pubInvalid = publications.length > 1 || (pub !== undefined && pub !== 'valid');
    const countries = params.getAll('country');
    const wrongCountry = countries.length > 1 || (countries.length === 1 && countries[0].toLowerCase() !== 'mk');
    return { demo: !pubInvalid && !wrongCountry && is('catalog', 'demo'), medicalOpen: !pubInvalid && !wrongCountry && is('medical', 'open'), pubInvalid, pub, wrongCountry };
  }
  function hasMemberContext(params) {
    try {
      const s = sessionStorage.getItem('radha-shkup-fable-import-session');
      if (['activated', 'signed-in'].includes(s)) return true;
    } catch {}
    return false;
  }
  function reason(id, settings, params) {
    if (settings.pubInvalid || settings.wrongCountry) return 'later';
    if (id === '04' && params && (params.get('from') !== 'member' || !hasMemberContext(params))) return 'later';
    if (id === '08') return 'later';
    if (settings.demo) return null;
    if (['07', '08', '09', '10'].includes(id)) return 'later';
    if (['03', '05'].includes(id) && !settings.medicalOpen) return 'medical';
    return null;
  }
  function carry(params, settings) {
    if (settings.demo) params.set('catalog', 'demo');
    if (settings.medicalOpen) params.set('medical', 'open');
    if (settings.pubInvalid && settings.pub !== undefined) params.set('pub', settings.pub);
    if (settings.wrongCountry) params.set('country', 'unavailable');
    return params;
  }
  window.RadhaServiceCatalogue = { labels, names, statusCopy, hasSerbian, release, reason, carry };
})();
