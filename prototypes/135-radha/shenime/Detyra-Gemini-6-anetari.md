# Detyra për Geminin · #135 · faqet e rrugëtimit të anëtarit sipas modelit të faqes së parë

Pronari, 2026-12-11: «Thuaj Geminit t'i përpunojë faqet e rrugëtimit të anëtarit sipas modelit të faqes së parë, duke ruajtur kontrollin F14 që të mos bjerë nën 36/40. Nëse e ngre në 40/40, edhe më mirë.»

## Ku
- Vetëm në `/Volumes/Dev2TB/development/interdomestik-crystal-home-worktrees/proto-135-radha/prototypes/135-radha`, dega `gaz/135-prototype`.
- Rregullat janë te `README.md`, gjuha e dizajnit te `DIZAJNI-FAQET-E-TJERA.md`.
- Mos ekzekuto komanda dhe mos ndiz servera ose shfletues: matjen në M5 e bën Claude pas teje.
- Mos bëj commit; Claude e bën me parashtesën `gemini:`.

## Modeli
Faqja e parë: `green-card-mobile/light/kobalt/platforma/radha/public.html` → `r17Hero` te `assets/v135.js`, plus blloqet `gaz/135-one` në fund të `assets/v135.css`. Përdor të njëjtat elemente:
- paneli i sipërm;
- pllakat me ikonë dhe ›;
- etiketa-kapsulë;
- karta e errët IDA;
- paneli i kontaktit me orarin;
- lidhja-kapsulë.
Përdor të njëjtat ngjyra, pa ngjyra të reja.

## Faqet
`member-135.html`, që përdor `assets/v135.js` (pjesa «Rrjedha e anëtarit», pas `resetDemo`) dhe `assets/v135.css`:
1. `#aktiv` «Radha juaj» (e hapur dhe `&zyra=mbyllur`): gjendja e zyrës dhe «çfarë pritet sot» në panelin e sipërm, shërbimet si pllaka.
2. `#oferta`: para kërkesës, pas kërkesës dhe pas zgjedhjes së ekspertit.
3. `#dosja`: para dhe pas dërgimit të faturës; datat dhe historiku.
4. `#lendimi`, `#ndermjetesim` (para dhe pas), `#greencard`.

## Çfarë nuk duhet prishur: F14 ka qenë 40/40 këtu
- **Lidhjet e testeve:** mos i hiq dhe mos i riemërto atributet dhe ID-të:
  - `data-ask`, `data-ans`, `data-send`, `data-med`, `data-gc`, `data-v135-pay`, `data-v135-svc`, `data-v135-cta`, `data-v135-demo`, `data-v135-next`, `data-v135-done`;
  - `id="tab-0"`, `class="v135-back"`, `class="v135-chip"`;
  - lidhjet `#aktiv`, `#oferta`, `#dosja`, `#lendimi`, `#ndermjetesim`, `#greencard`;
  - `role`, `aria-*`, fokusi pas veprimeve (kërkesa → titulli i konfirmimit, skedat me shigjeta, kthimi → lidhja nisëse).
- **Teksti dhe të dhënat:** mos ndrysho tekstet e miratuara, datat sintetike ose logjikën. Ndryshimi është vetëm në pamje: klasa, mbështjellës dhe CSS.
- **Porta e tokenëve (`kontroll.html`):**
  - vetëm `var(--fs-label|--fs-body|--fs-title-s|--fs-title)`, me maksimum 4 madhësi për gjendje;
  - pesha vetëm `var(--fw-regular)` / `var(--fw-strong)` (400/600);
  - hapësira vetëm `var(--sp-*)`, rreze vetëm `var(--r-*)`, vija vetëm `var(--bw-*)`;
  - pa `margin: auto` te elementet me tekst, pa `style=""`, pa `<style>`.
- **Celulari:**
  - butonat kryesorë ≥56 px dhe mbi shiritin e poshtëm në 360×780;
  - objektivat ≥44 px;
  - në 320 px me tekst 200%, pa lëvizje horizontale.
- **Pa Google Fonts, CDN ose burime të tjera të jashtme.**
- **Verdikti:**
  - pa 24/7, ardhje, tërheqje, mbulim prapaveprues, garanci, diagnozë ose afat i premtuar;
  - pa «pronë» dhe pa «13 shërbime»;
  - VONESA «Në përgatitje».
- **CSS-ja e re:** në fund të `assets/v135.css`, nën koment `/* gemini: rrugëtimi i anëtarit */`, me përzgjedhës që fillojnë me `body[data-screen="member-135"]` ose me klasat ekzistuese të `member-135`, që faqet publike të mos preken.

## Kthe
Një listë të shkurtër: çfarë ndryshove për secilën faqe dhe cilët skedarë preke.
