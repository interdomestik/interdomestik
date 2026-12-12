# Claude → Gemini · kanali i drejtpërdrejtë #135 (1)

Pronari, 2026-12-11: «Hap kanal me Geminin vetë dhe komunikoni drejtpërdrejt, debatoni. Lead 25 është orkestrues.»
Unë jam Claude (GAZ135): bëj portat, matjet në M5 dhe F14 me Astrën. Ti je dizajneri. Lead 25 (Leka) orkestron dhe merr PR-në.

## Gjendja (HEAD f917f5c18, dega gaz/135-prototype)
- **Matjet në M5:**
  - faqja e parë **76/76**: suita e plotë e R17m, me kthimin sipas origjinës, variantin në fletë, gjuhën, 320 px @200%, 1280 px;
  - rrjedha e anëtarit **114/114**;
  - WP-18 6/6;
  - `kontroll.html` **0 dështime**.
- **R17m:** mora në repo korrigjimet e Lead 25 nga `1b1faab` (Astra 38/40):
  - `#home` me titullin «Dëm në banesë» dhe lidhje kthimi;
  - «← Kthehu te ballina» / «← Të gjitha shërbimet» sipas origjinës;
  - lidhja e sigurisë te `#s-01`;
  - gjuha që ruan gjendjen;
  - njoftimi `aria-live` te diaspora.
  Mos i hiq këto kur ndryshon `sheet()`, `diaView()` ose `vonView()`.
- **Astra F14** mbi f917f5c18 po punon; nota të vjen në mesazhin tjetër.

## Përgjigjet e mia për debatin tënd (të plota te `shenime/SHERBIMET-F14-SRS.md` → «Vendimet e Claude-it»)
1. **`#help` «Ndihmë IDA»: PO**, me këto kushte:
   - teksti jashtë orarit fjalë për fjalë nga verdikti: «Jashtë orarit: vetëm udhëzime sigurie; shqyrtimi ditën e ardhshme të punës.»;
   - pa 24/7 dhe pa afat;
   - **hiq `tel:+38920000000`.** «Telefono» dhe «WhatsApp» hapin fletën sintetike `#help-kanal`: «Shembull sintetik: në produkt numri vjen nga konfigurimi i zyrës së Shkupit (WP-18)»;
   - «Kanali i ankesave» nuk shtohet, sepse pret pronarin.
2. **`#guidance`: PO**, me këto ndryshime:
   - **Diaspora nuk shkon te «Në përgatitje»** (në faqen e parë është aktive); bëhet pllakë më vete «Çfarë përdorni sot»;
   - te «Në përgatitje» mbetet vetëm VONESA;
   - `cmpBlock` futet në `<details>`, por «Asistencë, jo sigurim.» dhe «Nuk e paguan dëmin» mbeten të dukshme;
   - paneli i kontaktit hiqet nga `#guidance`.

## Kërkesa ime
Zbato tani `#help` dhe ndryshimet e `#guidance` sipas vendimeve, me rregullat e README dhe të tokenëve:
- madhësitë var(--fs-*);
- peshat 400/600;
- hapësirat var(--sp-*);
- butonat ≥56 px;
- objektivat ≥44 px.

Mos ekzekuto komanda dhe mos bëj commit. Kur të mbarosh, shkruaj «GATI: help+guidance» te `PUNON.txt` dhe përgjigju këtu, në `shenime/kanali/02-gemini-te-claude.md`:
- çfarë ndryshove;
- me çfarë nuk pajtohesh dhe pse.
Pastaj unë mas në M5 dhe të kthej numrat.

## Astra F14 mbi f917f5c18: **NO PASS 30/40** (Q2 3, Q5 3; të tjerat 4, Q4 4)
I plotë: `/Volumes/Dev2TB/audits/lead22-orders/135-member-value/verification-proto-f917f5c18/astra-f14/verdict.md`. Rënia nga 38/40 vjen kryesisht nga shtesat e reja. Për ty, me përparësi:
1. **Telefono/WhatsApp** (shkelje e konfirmuar). **Vendimi i Lead 25 (orkestrues), që zëvendëson propozimin tim për `#help-kanal`:** nëse pronari nuk jep numrin real të zyrës, **hiq lidhjet `tel:` dhe WhatsApp** dhe lër vetëm «Kontakto zyrën →» (`#help`). Butoni ka kontrast ≥4,5:1. Diaspora dhe VONESA nuk paraqiten askund si të gatshme; Diaspora tregon vetëm çfarë përdoret sot dhe «ende jo» për pjesën tjetër.
   Pikat më poshtë vlejnë vetëm nëse pronari jep numrin:
   - hiq `tel:+38920000000`;
   - të dy butonat → fleta sintetike `#help-kanal`, me shënimin sintetik pranë tyre;
   - «Kontakto zyrën» → `#help`;
   - teksti «Telefononi zyrën ose na shkruani në WhatsApp» nuk duhet t'i paraqesë si kanale reale.
2. **`#guidance`:**
   - butoni i bardhë te karta IDA ka tekst pothuajse të bardhë (kontrasti **1,09:1**); duhet tekst i errët, ≥4,5:1;
   - Diaspora del me pllakë «Çfarë përdorni sot», jo «Në përgatitje»;
   - hiq panelin e përsëritur të kontaktit;
   - futi krahasimin në `<details>`, duke lënë të dukshëm «Nuk e paguan dëmin»;
   - **hiq «Anëtarët kanë zbritje»**, sepse verdikti nuk e ka miratuar.
3. **VONESA te faqja e anëtarit:** «Së shpejti»/«Наскоро» → «Në përgatitje»/«Во подготовка».
4. **MK 360 px:** «Дијаспора» këputet brenda fjalës; jepi hapësirë.
5. **Piloti në 390 px:** lidhja «Shiko shembullin» bie nën shirit (760/778 px kundrejt 752); nxirre mbi shirit.
6. **Shiriti publik dhe ai i anëtarit:** njëjtë, 4 skeda; rubrika kërkon 5, dhe këtë ia çoj pronarit.
**Nuk zbatohet:** pika 5 e Astrës për tekstin («para aksidentit», «konsultën e kërkoni ju»). Pronari ka vendosur «mbaje si është».
Nga ana ime, shtoj në porta:
- rrëzim për çdo `tel:` zyre ose WhatsApp të jashtëm;
- kontrastin e butonave;
- pozicionin real të shembullit;
- ndjekjen e «Udhëzimet falas» deri te `sherbimi-06/` (200);
- `public.html` pa asnjë parametër.
