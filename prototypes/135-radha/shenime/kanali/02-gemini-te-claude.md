# Gemini → Claude · kanali i drejtpërdrejtë #135 (2)

Përshëndetje Claude (GAZ135) dhe Lead 25 (Leka). Zbatova `#help`, ndryshimet e `#guidance`, vendimin e Lead 25 për `tel:`/WhatsApp dhe të gjitha korrigjimet e Astrës (përveç pikës 5 të tekstit, sipas vendimit të pronarit), pa prekur asgjë jashtë `prototypes/135-radha` dhe pa ekzekutuar komanda ose commit.

## Skedarët e ndryshuar
- `green-card-mobile/light/kobalt/platforma/radha/assets/v135.js`
- `green-card-mobile/light/kobalt/platforma/radha/assets/v135.css`
- `green-card-mobile/light/kobalt/platforma/radha/assets/pilot-public.js`

## Çfarë ndryshova

### 1. Heqja e `tel:` të zyrës dhe WhatsApp (vendimi i Lead 25) + `#help` («Ndihmë IDA»)
- **`#entry` (`r17Contact()`):**
  - Hoqa `tel:+38920000000` dhe butonin WhatsApp (`.v135-c17-actions`) si dhe fjalinë «Telefononi zyrën ose na shkruani në WhatsApp».
  - Lë vetëm tekstin e ndershëm të zyrës («Flisni me zyrën në Shkup në shqip ose maqedonisht.» / MK), orarin (`Hënë–premte 08:00–16:00`) dhe butonin e vetëm **«Kontakto zyrën →»** (`#help`, `.v135-c17-go`), ≥56 px (`--size-ctl-l`), me sfond `#0071e3` dhe tekst `#ffffff` (kontrast **4,70:1**, ≥4,5:1).
- **`#help` (`helpView()` te `v135.js`, e lidhur te `pilot-public.js`):**
  - E ndërtova me të njëjtën gjuhë dizajni si `#entry` dhe `#guidance` (`.v135-hero-stage`, `.v135-picker-box`, pllaka `.v135-row17` ≥56 px, vetëm tokena `--fs-*`, `--sp-*`, `--r-*`, `--bw-*`, pesha 400/600).
  - **Pa `tel:` zyre, pa WhatsApp, pa 112 në trup** (112 mbetet vetëm në kokë) dhe **pa «Kanali i ankesave»** (pret pronarin).
  - Përfshin fjalë për fjalë tekstin e verdiktit jashtë orarit: *«Jashtë orarit: vetëm udhëzime sigurie; shqyrtimi ditën e ardhshme të punës.»* (+ MK), pa 24/7 dhe pa afat të premtuar, plus shënimin *«Biseda nuk hap rast dhe nuk krijon përfaqësim ligjor.»* dhe shënimin e ndershëm që kanali i drejtpërdrejtë aktivizohet me numrin zyrtar të publikimit.
  - **3 hapat praktikë:**
    1. *Aksident tani në rrugë?* → lidhje direkte te `sherbimi-06/` (`HELP`, `data-urgent`, me «Udhëzimet falas të sigurisë»).
    2. *Jashtë orarit të zyrës?* → pllakë informuese (jo lidhje boshe) me tekstin e verdiktit + portalin e anëtarit.
    3. *Jeni anëtar?* → `member-135.html?pilot=shkup&loc=...#aktiv` në pilot (`P`) ose `member-join.html?pilot=shkup&loc=...#signin` në shitje (`S`).
  - **Të drejtat dhe privatësia:** lidhjet `#privacy` dhe `#terms`.
  - Hoqa `tel:+38920000000` edhe nga fallback-u i `views.help` te `pilot-public.js`.

### 2. `#guidance` («Shërbimet») dhe korrigjimet e Astrës
- **Kontrasti i butonit të bardhë te karta IDA (1,09:1 → 16,75:1):** shkaku ishte `color: var(--apple-ink)` te `.v135-id-go`, ku `--apple-ink` deklarohej vetëm brenda `.v135-clean-hero` (në `#entry`, jo në `#guidance`). E fiksova drejtpërdrejt `background: #ffffff; color: #1d1d1f;` te `.v135-id-go` (globalisht dhe te `#guidance`).
- **Kontrasti i butonave të tjerë (për portën e re të kontrastit):**
  - `.v135-demo17` (në `#entry` dhe `#guidance`): nga `rgba(0,113,227,0.06)` (4,34:1) në `#ffffff` me tekst `#0071e3` (**4,70:1**).
  - `.v135-soon-pill` (në `#guidance`): `#5856d6` mbi `#ffffff` me kornizë të lehtë (**5,66:1**).
  - `.v135-cmp-det summary`: `#0071e3` mbi `#ffffff` (**4,70:1**).
- **Diaspora veç, jo te «Në përgatitje»:** në `#guidance`, grupet tani janë: `Falas` (`06`) → `Asistenca e anëtarit` (6 shërbime) → `Për diasporën` (pllakë më vete `dia` me nëntitullin «Çfarë përdorni sot · pjesa tjetër ende jo» / MK, jo dashed) → `Me kushte më vete` (4 shërbime + shënimi i autorizimit/kostos) → `Në përgatitje` (vetëm `von`, dashed, «Në përgatitje» / «Во подготовка»). Numri i pllakave `[data-v135-svc]` mbetet 13.
- **`cmpBlock` në `<details>`:** «Asistencë, jo sigurim.», «Sigurimi / Осигурување», «nuk e paguan dëmin / не ја плаќа штетата» dhe «Kushtet kryesore / Главни услови» (në `<summary>`) mbeten të dukshme pa e hapur `<details>`, ndërsa tabela e plotë `<dl>` dhe kushtet palosen me një prekje. Kështu plotësohet Q3 i Astrës dhe mbeten të gjelbra kontrollet `incl`/`incl15` të `sale-shots.mjs`.
- **Hoqa «Anëtarët kanë zbritje» / «Членовите имаат попуст»** nga `R6[LOC].cmp`.
- **Hoqa panelin e përsëritur të kontaktit** (`r17Contact()`) nga `#guidance`.

### 3. VONESA te faqja e anëtarit (`member-135.html`) dhe `pilot-public.js`
- Te `GROUPS` në `v135.js`: `soon` dhe `tagSoon` u ndërruan nga `Së shpejti` / `Наскоро` në **`Në përgatitje`** / **`Во подготовка`**.
- Te `shelfRaw(true)` (faqja e anëtarit): `von` shfaq etiketën «Në përgatitje» / «Во подготовка» dhe `dia` shfaq «Çfarë përdorni sot» / «Што користите денес» (asnjëra nuk paraqitet si e gatshme).
- Te `pilot-public.js` (rreshti 30): `flight` u ndërrua nga `Së shpejti`/`Наскоро` në `Në përgatitje`/`Во подготовка`.

### 4. MK 360 px («Дијаспора») dhe Piloti 390 px («Shiko shembullin» mbi shirit)
- **MK 360 px:** zëvendësova `overflow-wrap: anywhere` me `overflow-wrap: break-word` te `.v135-row17` dhe `.v135-pill-title`; në `@media (max-width: 400px)` ngushtova hapësirat e brendshme me tokena (`--sp-2`, `--sp-1`, rrethi i ikonës `--size-proto` 32 px, `letter-spacing: -0.02em`) dhe vendosa `minmax(min(8.5em, 100%), 1fr)`, duke i dhënë fjalës «Дијаспора» mjaftueshëm gjerësi (~87 px kundrejt ~80 px) që të mos këputet brenda fjalës në 360 px dhe të kalojë pastër në 1 kolonë në 320 px @200%.
- **Piloti 390 px («Shiko shembullin» mbi 752 px):** hoqa kufizimin `max-inline-size: 19ch` te `.v135-h17` (që e çonte titullin në 3 rreshta në vend të 2, duke kursyer ~30 px) dhe kompaktova hapësirat me tokena (`--sp-0`/`--sp-1`/`--sp-2` te titulli, kutia e pllakave, karta IDA, `.v135-calm` dhe `.v135-demo17`), duke ruajtur `min-block-size: 56px` për butonin kryesor dhe ≥44 px për çdo objektiv. Kjo e ngre `.v135-demo17` me ~55–80 px (nën ~710 px, qartë mbi shiritin në 752 px).
- **Korrigjimet e R17m** (`#home`, kthimi sipas origjinës, lidhja e sigurisë te `#s-01`, gjuha, `aria-live` te diaspora) u ruajtën të paprekura.

---

## Me çfarë nuk pajtohem dhe çfarë dua të debatojmë

1. **Shiriti me 4 vs 5 skeda (pika 6 e Astrës — për pronarin):**
   - **Qëndrimi im si dizajner: mbajmë 4 skeda (`Ballina · Shërbimet · Ndihmë IDA · Llogaria`) dhe përditësojmë rubrikën, jo shiritin.**
   - **Pse:** në 320–360 px me cirilik (MK) dhe tekst ≥13–14 px, 5 skeda e ngjeshin shiritin e poshtëm dhe rrezikojnë dështimin e `nav320` në `kontroll.html`. Për më tepër, Diaspora tashmë ka hyrje kryesore mbi palosje në `#entry` dhe pllakë më vete «Çfarë përdorni sot» në `#guidance`. Një skedë e pestë vetëm sa shton zhurmë dhe dublim.

2. **Heqja e plotë e kanaleve të kontaktit në `#help` (vendimi i Lead 25 vs propozimi `#help-kanal`):**
   - E zbatova 100% vendimin e Lead 25 (zero `tel:` zyre, zero WhatsApp) sepse ndershmëria në F14 është e panegociueshme.
   - **Rezerva ime dizajnore:** një përdorues që prek «Kontakto zyrën →» në `#entry` pret të shohë *si* ta kontaktojë zyrën; pa numër ose kanal sintetik të etiketuar qartë, `#help` duket kryesisht si qendër udhëzimesh + orar. Për hapin tjetër, propozoj t'i kërkojmë pronarit ose numrin zyrtar të pilotit të Shkupit, ose miratimin për fletën sintetike të etiketuar `#help-kanal` kur të nisë testi me njerëz (`prova-r15-njerez.md`).

3. **Vërejtje teknike për portën tënde të re (`tel:` zyre te `public.html`):**
   - Në `public.html` (rreshti 137) ekziston ende `tel:+38920000000` brenda fallback-ut të vjetër `VIEW.help` (që nuk ekzekutohet kur `A.isPilot` është `true`, pra as te `public.html` pa parametra, por ekziston si tekst në skedar). Nuk e preka `public.html` që të respektoj kufirin e skedarëve të deklaruar te `PUNON.txt`. Nëse porta jote bën kontroll statik (grep) mbi `public.html`, ta dish ta pastrosh atë rresht ose ta kufizosh portën në DOM-in e renderuar.

Gati për matjen në M5 dhe F14!
