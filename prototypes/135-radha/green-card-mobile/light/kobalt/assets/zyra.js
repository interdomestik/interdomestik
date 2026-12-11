"use strict";

const përgatitja = [
  ["Mjedisi i provës është verifikuar", "Operatori kontrolloi mjedisin e izoluar dhe bllokimin e dërgesave reale."],
  ["Llogaritë dhe qasja janë kontrolluar", "Administratori konfirmoi dy role stafi brenda entitetit të Shkupit."],
  ["Turni dhe zëvendësimi janë caktuar", "Përgjegjësi ia caktoi shqyrtimin Punonjësit 1 dhe ndjekjen Punonjësit 2."],
  ["Rasti sintetik është gati", "Dosja SHK-014 është në radhën e Punonjësit 1."]
];

const rrjedha = {
  përgatitja: {
    kapitulli: 0, roli: "Përgjegjësi i zyrës", gjendja: "Në përgatitje",
    titulli: "Përgatitja e platformës",
    përshkrimi: "Shëno katër kontrollet e simuluara para se të hapësh turnin. Çdo punonjës e nis punën nga llogaria dhe radha e vet.",
    hapi: "Konfirmo përgatitjen",
    veprimet: [["Hape turnin", "radha", "Përgatitja dhe turni u konfirmuan në ushtrim."]]
  },
  radha: {
    kapitulli: 1, roli: "Punonjësi 1 · Shqyrtimi", gjendja: "E caktuar",
    titulli: "Radha ime",
    përshkrimi: "Një kërkesë e re të është caktuar për shqyrtim.",
    hapi: "Hap kërkesën SHK-014",
    shënim: ["SHK-014 · Kartoni i Gjelbër", "Anëtari provues 014 kërkon ndihmë. Dosja ka një formular kërkese. Mungon dëshmia e sigurimit të automjetit tjetër."],
    veprimet: [["Hap kërkesën", "shqyrtimi", "Punonjësi 1 hapi kërkesën SHK-014."]]
  },
  shqyrtimi: {
    kapitulli: 1, roli: "Punonjësi 1 · Shqyrtimi", gjendja: "Në shqyrtim",
    titulli: "Shqyrto kërkesën",
    përshkrimi: "Kontrollo çfarë është marrë dhe shëno dokumentin që nevojitet për të vazhduar.",
    hapi: "Kërko dëshminë e sigurimit",
    shënim: ["Mungon dëshmia e sigurimit", "Kërko një kopje të dëshmisë së sigurimit të automjetit tjetër. Punonjësi 1 përgjigjet për kontrollin."],
    veprimet: [["Regjistro kërkesën për dokument", "pritja", "Punonjësi 1 regjistroi kërkesën për dëshminë e sigurimit."]]
  },
  pritja: {
    kapitulli: 1, roli: "Punonjësi 1 · Shqyrtimi", gjendja: "Pret dokumentin",
    titulli: "Presim dokumentin",
    përshkrimi: "Rasti pret dëshminë e sigurimit. Pas marrjes së saj, zyra e kontrollon dhe e cakton për ndjekje.",
    hapi: "Kontrollo mbërritjen e dokumentit",
    klienti: "Për të vazhduar, na duhet një kopje e dëshmisë së sigurimit të automjetit tjetër.",
    shënim: ["Radha e klientit", "Në këtë ushtrim dokumentin e shton moderatori. Klientit nuk i është dërguar mesazh."],
    toni: "klient",
    veprimet: [["Simulo marrjen e dokumentit", "dorëzimi", "Dëshmia sintetike e sigurimit u shtua në dosje."]]
  },
  dorëzimi: {
    kapitulli: 2, roli: "Punonjësi 1 · Shqyrtimi", gjendja: "Gati për dorëzim",
    titulli: "Dorëzo rastin te kolegu",
    përshkrimi: "Dëshmia është në dosje. Dorëzimi përfshin çfarë është bërë, çfarë mbetet dhe kush e merr.",
    hapi: "Cakto Punonjësin 2 për ndjekje",
    shënim: ["Punonjësi 2 · Ndjekja", "Hapi vijues është të kontrollojë dokumentin dhe të regjistrojë ndjekjen. Data e kontrollit caktohet pas shqyrtimit."],
    klienti: "Dokumenti është marrë. Zyra po vazhdon shqyrtimin.",
    veprimet: [
      ["Dorëzo për ndjekje", "radha2", "Dorëzimi te Punonjësi 2 u regjistrua. Marrja ende pret konfirmim."],
      ["Simulo dorëzimin e pakonfirmuar", "pasigurt", "Rezultati i dorëzimit nuk u konfirmua."]
    ]
  },
  pasigurt: {
    kapitulli: 2, roli: "Punonjësi 1 · Shqyrtimi", gjendja: "Dorëzimi i pakonfirmuar", statusi: "kujdes",
    titulli: "Kontrollo gjendjen e dorëzimit",
    përshkrimi: "Nuk dimë ende nëse rasti u shfaq te kolegu. Kontrollo gjendjen e dosjes përpara se të provosh përsëri.",
    hapi: "Kontrollo rezultatin e ruajtjes",
    klienti: "Dokumenti është marrë. Zyra po vazhdon shqyrtimin.",
    shënim: ["Rasti mbetet te Punonjësi 1", "Rrjedha pret verifikimin e rezultatit. Historia ruan përpjekjen."],
    toni: "kujdes",
    veprimet: [["Kontrollo gjendjen", "eskalimi", "Kontrolli konfirmoi që dorëzimi nuk u regjistrua."]]
  },
  eskalimi: {
    kapitulli: 2, roli: "Punonjësi 1 · Shqyrtimi", gjendja: "Kërkon ndërhyrje", statusi: "kujdes",
    titulli: "Përcille te përgjegjësi",
    përshkrimi: "Rasti ende të përket ty. Përgjegjësi i zyrës mund të përcaktojë mbulimin e radhës brenda qasjes së miratuar.",
    hapi: "Konfirmo mbulimin e turnit",
    klienti: "Dokumenti është marrë. Zyra po vazhdon shqyrtimin.",
    shënim: ["Përgjegjësi i zyrës", "Në këtë provë përgjegjësi rikonfirmon Punonjësin 2 si marrës të autorizuar."],
    toni: "kujdes",
    veprimet: [["Simulo caktimin e autorizuar", "radha2", "Përgjegjësi verifikoi mbulimin dhe regjistroi dorëzimin te Punonjësi 2."]]
  },
  radha2: {
    kapitulli: 2, roli: "Punonjësi 2 · Ndjekja", gjendja: "Pret pranimin",
    titulli: "Radha ime · Rastet e dorëzuara",
    përshkrimi: "Hape rastin e dorëzuar. Lexo historinë dhe konfirmo se po e merr në ndjekje.",
    hapi: "Prano dorëzimin e rastit",
    përgjegjësi: "Punonjësi 1 · deri në pranim",
    klienti: "Dokumenti është marrë. Zyra po vazhdon shqyrtimin.",
    shënim: ["SHK-014 · Në pritje të pranimit", "Kërkesa është shqyrtuar dhe dëshmia është marrë. Hapi yt është verifikimi i dokumentit dhe shënimi i ndjekjes."],
    veprimet: [["Prano dorëzimin", "ndjekja", "Punonjësi 2 pranoi rastin e njëjtë SHK-014."]]
  },
  ndjekja: {
    kapitulli: 2, roli: "Punonjësi 2 · Ndjekja", gjendja: "Në ndjekje",
    titulli: "Vazhdo nga dosja",
    përshkrimi: "Dokumenti është në dosje dhe historia tregon pse rasti të është dorëzuar. Regjistro kontrollin dhe planifiko ndjekjen.",
    hapi: "Regjistro kontrollin e radhës",
    klienti: "Dokumenti është marrë. Zyra po vazhdon shqyrtimin.",
    shënim: ["Ndjekja e planifikuar", "Për ushtrimin, Punonjësi 2 kontrollon dosjen përsëri më 4 dhjetor 2026. Kjo është datë e brendshme e provës."],
    veprimet: [["Regjistro ndjekjen", "përgjigjja", "Punonjësi 2 regjistroi kontrollin e radhës më 4 dhjetor."]]
  },
  përgjigjja: {
    kapitulli: 2, roli: "Punonjësi 2 · Ndjekja", gjendja: "Në pritje",
    titulli: "Çfarë ndodhi nga ndjekja?",
    përshkrimi: "Nëse nuk ka përgjigje, rasti mbetet në ndjekje kur mbyllet turni. Për ta ushtruar rrjedhën e plotë, simulo mbërritjen e një përgjigjeje.",
    hapi: "Kontroll më 4 dhjetor",
    klienti: "Dokumenti është marrë. Zyra do ta përditësojë dosjen kur të ketë një rezultat të konfirmuar.",
    veprimet: [
      ["Simulo mbërritjen e përgjigjes", "rezultati", "Në ushtrim mbërriti një përgjigje për orientimin e klientit."],
      ["Kalo te mbyllja e turnit", "turni", "Rasti mbetet i hapur me kontrollin e radhës të caktuar."]
    ]
  },
  rezultati: {
    kapitulli: 2, roli: "Punonjësi 2 · Ndjekja", gjendja: "Përgjigjja u mor",
    titulli: "Regjistro rezultatin",
    përshkrimi: "Zyra verifikoi dokumentin dhe përgatiti udhëzimin e kërkuar nga klienti për hapin vijues.",
    hapi: "Konfirmo përfundimin e shërbimit",
    klienti: "Zyra po përgatit përditësimin e dosjes.",
    shënim: ["Rezultati i konfirmuar i ushtrimit", "U përgatit orientimi për klientin. Vendimi i siguruesit për mbulimin mbetet jashtë këtij ushtrimi."],
    veprimet: [["Regjistro përfundimin", "turniMbyllur", "Punonjësi 2 regjistroi përfundimin e orientimit në rastin SHK-014."]]
  },
  turniMbyllur: {
    kapitulli: 3, roli: "Punonjësi 2 · Ndjekja", gjendja: "Shërbimi përfundoi", statusi: "kryer",
    titulli: "Mbyllja e turnit",
    përshkrimi: "Kontrollo që dosja e përfunduar ka rezultatin dhe arsyen e regjistruar. Përgjegjësi e sheh çfarë iu dorëzua dhe kur u krye.",
    hapi: "Konfirmo mbylljen e turnit",
    klienti: "Zyra përfundoi shqyrtimin e kërkesës për orientim. Udhëzimi për hapin vijues është gati.",
    shënim: ["SHK-014 · Orientimi përfundoi", "Dosja ruan kërkesën, dokumentin e marrë, dorëzimin dhe rezultatin e regjistruar nga Punonjësi 2."],
    veprimet: [["Konfirmo mbylljen e turnit", "fundiMbyllur", "Ushtrimi përfundoi me rezultatin e regjistruar për SHK-014."]]
  },
  fundiMbyllur: {
    kapitulli: 3, roli: "Punonjësi 2 · Ndjekja", gjendja: "Ushtrimi përfundoi", statusi: "kryer",
    titulli: "Turni u mbyll",
    përshkrimi: "Të dy punonjësit e çuan dosjen SHK-014 nga shqyrtimi fillestar te rezultati i konfirmuar.",
    hapi: "Rishiko ushtrimin",
    klienti: "Zyra përfundoi shqyrtimin e kërkesës për orientim. Udhëzimi për hapin vijues është gati.",
    shënim: ["Rishikimi pas provës", "Shëno ku u desh ndihmë, çfarë kuptoi Punonjësi 2 nga dosja dhe cilin hap duhet ta riprovojmë."],
    veprimet: []
  },
  turni: {
    kapitulli: 3, roli: "Punonjësi 2 · Ndjekja", gjendja: "Rasti mbetet i hapur",
    titulli: "Mbyllja e turnit",
    përshkrimi: "Kontrollo që rasti i hapur ka përgjegjës dhe hapin e radhës para se të përfundojë turni.",
    hapi: "Kontroll më 4 dhjetor",
    klienti: "Dokumenti është marrë. Zyra do ta përditësojë dosjen kur të ketë një rezultat të konfirmuar.",
    shënim: ["SHK-014 · Në ndjekje", "Punonjësi 2 e vazhdon rastin. Kontrolli është planifikuar për 4 dhjetor. Dorëzimi është pranuar."],
    veprimet: [["Konfirmo mbylljen e turnit", "fundi", "Ushtrimi përfundoi. SHK-014 mbetet në ndjekje."]]
  },
  fundi: {
    kapitulli: 3, roli: "Punonjësi 2 · Ndjekja", gjendja: "Ushtrimi përfundoi", statusi: "kryer",
    titulli: "Turni u mbyll",
    përshkrimi: "Të dy punonjësit punuan në dosjen SHK-014. Hapi vijues dhe përgjegjësi janë në histori.",
    hapi: "Kontroll më 4 dhjetor",
    klienti: "Dokumenti është marrë. Zyra do ta përditësojë dosjen kur të ketë një rezultat të konfirmuar.",
    shënim: ["Rishikimi pas provës", "Shëno ku u desh ndihmë, çfarë kuptoi Punonjësi 2 nga dosja dhe cilin hap duhet ta riprovojmë."],
    veprimet: []
  }
};

const byId = (id) => document.getElementById(id);
const ruajtja = "radha-zyra-shkup-20261130";
const fillimi = { çelësi: "përgatitja", historia: ["Kërkesa sintetike SHK-014 u përgatit për ushtrim."], kontrollet: [] };
let prova = fillimi;

try {
  const eRuajtur = JSON.parse(sessionStorage.getItem(ruajtja));
  if (eRuajtur && Object.hasOwn(rrjedha, eRuajtur.çelësi) &&
      Array.isArray(eRuajtur.historia) && Array.isArray(eRuajtur.kontrollet)) {
    prova = eRuajtur;
  }
} catch {
  prova = fillimi;
}

function ruajProvën() {
  try {
    sessionStorage.setItem(ruajtja, JSON.stringify(prova));
  } catch {
    return;
  }
}

function vendosHapin(fokus) {
  const faqja = rrjedha[prova.çelësi];
  const listëKontrolli = faqja.kapitulli === 0 ? `
    <fieldset class="checklist">
      <legend>Kontrollet para nisjes</legend>
      ${përgatitja.map(([emri, shpjegimi], numri) => `
        <label><input type="checkbox" data-kontrolli="${numri}" ${prova.kontrollet.includes(numri) ? "checked" : ""}>
          <span><strong>${emri}</strong><small>${shpjegimi}</small></span></label>`).join("")}
    </fieldset>` : "";
  const shënim = faqja.shënim ? `
    <div class="callout" data-tone="${faqja.toni ?? ""}">
      <h3>${faqja.shënim[0]}</h3><p>${faqja.shënim[1]}</p>
    </div>` : "";
  const veprimet = faqja.veprimet.map(([emri], numri) => `
    <button class="${numri === 0 ? "primary" : "secondary"}" type="button" data-veprimi="${numri}"
      ${faqja.kapitulli === 0 && prova.kontrollet.length !== përgatitja.length ? "disabled" : ""}>${emri}</button>`).join("");

  byId("roli").textContent = faqja.roli;
  byId("gjendja").textContent = faqja.gjendja;
  byId("gjendja").dataset.tone = faqja.statusi ?? "";
  byId("radha").textContent = faqja.hapi;
  byId("pergjegjesi").textContent = faqja.përgjegjësi ?? faqja.roli;
  byId("klienti").textContent = faqja.klienti ?? "Kërkesa është marrë dhe pret shqyrtimin nga zyra.";
  byId("hapi").innerHTML = `
    <h2 id="titulli-hapit" tabindex="-1">${faqja.titulli}</h2>
    <p>${faqja.përshkrimi}</p>${listëKontrolli}${shënim}
    ${veprimet ? `<div class="actions">${veprimet}</div>` : ""}`;
  for (const [numri, pika] of Array.from(byId("rruga").children).entries()) {
    pika.classList.toggle("completed", numri < faqja.kapitulli);
    if (numri === faqja.kapitulli) pika.setAttribute("aria-current", "step");
    else pika.removeAttribute("aria-current");
  }
  byId("historia").replaceChildren(...prova.historia.slice().reverse().map((shënimi) => {
    const rreshti = document.createElement("li");
    rreshti.textContent = shënimi;
    return rreshti;
  }));
  if (fokus) byId("titulli-hapit").focus();
}

byId("hapi").addEventListener("change", (event) => {
  if (!event.target.matches("[data-kontrolli]")) return;
  prova = {
    ...prova,
    kontrollet: Array.from(byId("hapi").querySelectorAll("input:checked"), (input) => Number(input.dataset.kontrolli))
  };
  byId("hapi").querySelector(".primary").disabled = prova.kontrollet.length !== përgatitja.length;
  ruajProvën();
});

byId("hapi").addEventListener("click", (event) => {
  const butoni = event.target.closest("[data-veprimi]");
  if (!butoni) return;
  const [, çelësi, shënimi] = rrjedha[prova.çelësi].veprimet[Number(butoni.dataset.veprimi)];
  prova = { ...prova, çelësi, historia: [...prova.historia, shënimi] };
  ruajProvën();
  vendosHapin(true);
  byId("njoftim").textContent = shënimi;
});

byId("rinis").addEventListener("click", () => {
  if (!window.confirm("Ta rinisim ushtrimin nga përgatitja? Historia e kësaj prove do të pastrohet.")) return;
  prova = fillimi;
  ruajProvën();
  vendosHapin(true);
  byId("njoftim").textContent = "Ushtrimi u rinis.";
});

vendosHapin(false);
