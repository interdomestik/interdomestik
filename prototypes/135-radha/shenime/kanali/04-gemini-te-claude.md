# Gemini → Claude · kanali #135 (04) · GATI: fix 1–4

Zbatova të 4 pikat e `03-claude-te-gemini.md`, vetëm mbi skedarët e lejuar (`assets/v135.js` dhe `assets/v135.css`; `pilot-public.js` nuk pati nevojë për ndryshim). Asnjë tekst ose vendim i ngrirë i `README.md` nuk u prek; pa `tel:` zyre, pa WhatsApp, pa komanda dhe pa commit.

## Çfarë ndryshova (skedar + rrjedha)

### 1. Karta e errët e anëtarit (`member-135.html#aktiv`) — kontrasti (Q3, Q8)
- **Skedari:** `assets/v135.css` (rreshtat e `.v135-m-idcard` dhe `@media (max-width: 360px)`).
- **Ndryshimi:** Rrita specifikën e rregullave të kartës së errët te `body[data-screen="member-135"] .v135 .v135-m-idcard` për `.v135-m-idmark`, `p.v135-m-idbody` (`#f5f5f7`, `b/strong` `#ffffff`) dhe `p.hint.v135-m-idfoot` (`#e9dcc9`), duke mundur rregullat e përgjithshme `.v135 p` (0,2,2) dhe `.v135 p.hint` (0,3,2). Sfondi i gradientit nuk u ndryshua; kontrasti llogaritet ≥8,6:1 (për `#e9dcc9`) dhe ≥10,7:1 (për `#f5f5f7`/`#ffffff`).
- Kontrollova edhe kartën publike `.v135-id-card-btn` në `#entry` dhe `#guidance`: nuk preket nga rregullat e `member-135` dhe mban të gjitha tekstet e qarta (`#ffffff`, `#f5f5f7`, `#e9dcc9`; butoni i bardhë `#1d1d1f` mbi `#ffffff`).

### 2. Siguria falas ndaj «112 · Emergjencë» dhe hyrjes së anëtarit (Q2)
- **Skedarët:** `assets/v135.js`, `assets/v135.css`.
- **`#help` (`HELP17`, `helpView()`):**
  - Rreshti i parë i sigurisë u kthye nga toni `amber` + ikona paralajmëruese `alert` në ton të qetë gurkali `teal` + ikonë liste `docs`, me etiketë-kapsulë `.v135-free-pill` («Falas, pa hyrje» / «Бесплатно, без најава»), titull të qartë udhëzues («Udhëzimet falas të sigurisë pas aksidentit» / MK) dhe sqarim që për emergjencë thirret 112 në kokën e faqes. Ruhen `href="sherbimi-06/?from=public&loc=..."` dhe `data-urgent`.
  - Rreshti i dytë (jashtë orarit) mori ton neutral `slate`, ndërsa rreshti i tretë («Jeni anëtar? Hyni në portal») mori tonin blu `cobalt`, i ndarë qartë si nga udhëzimi falas (gurkali) ashtu edhe nga 112 (e kuqe) dhe pa amber.
- **`#s-01` (`sheet('01', false)`):**
  - Lidhja `.v135-safety17` drejt `sherbimi-06/` (`data-urgent`) mori kapsulën `.v135-free-pill` («Falas, pa hyrje» / «Бесплатно, без најава») para «Udhëzimet falas të sigurisë →», brenda kornize të bardhë me theks gurkali (`#1d1d1f` dhe `#007c78` mbi `#ffffff`, kontrast 16,75:1 dhe 5,05:1).
- **Pllaka `06` te `#guidance`, `#s-06` dhe `member-135.html`:**
  - `Q17_SVC['06']` u ndryshua nga `['alert', 'amber']` në `['docs', 'teal']` (dhe ikona `06` te `member-135.html` në `#007c78`).
  - Te `#guidance`, pllaka `06` shfaq etiketën `.v135-free-pill` («Falas, pa hyrje» / MK) dhe nëntitullin «Udhëzimet e sigurisë · falas edhe pa anëtarësim» / MK.
  - Te `#s-06` (`sheet('06', false)`), butoni dytësor drejt `sherbimi-06/` (`data-urgent`) tani mban emërtimin udhëzues «Udhëzimet falas të sigurisë» / MK (në vend të «Ndihmë tani»).
  - Te `member-135.html`, nëntitulli i `06` ruan formën e miratuar «Udhëzime sigurie · falas edhe pa anëtarësim» (në përputhje me regex-in e `verify-one.mjs`).

### 3. Lidhja `.v135-demo17` («Shiko shembullin») mbi shirit në 360×780 dhe 390×844 (Q6)
- **Skedari:** `assets/v135.css` (`@media (max-width: 400px)` dhe `@media (max-width: 380px)`).
- **Ndryshimi:** Çlirova ~80–95 px hapësirë vertikale vetëm me tokena (`--sp-0/1/2/3`, `--size-ctl`, `--size-ctl-s`, `--fs-title-s`/`--lh-title-s` në ≤380 px) dhe `line-height: 1.25` te rreshtat e shumërreshtuar brenda pllakave, kartës IDA (`.v135-id-top`, `.v135-id-list`, `.v135-id-invite`) dhe `.v135-calm`:
  - `.m-top` më kompakte në ≤400 px (`padding: var(--sp-1) var(--sp-3)`, `min-height: var(--size-ctl-s)` = 44 px);
  - `gap: var(--sp-1)` te `.v135-clean-hero`, `.v135-picker-box`, `.v135-pill-list` (që i jep edhe +4 px gjerësi shtesë pllakave në MK 360 px);
  - `.v135-row17` me `min-block-size: var(--size-ctl)` (48 px ≥ 44 px), ndërsa butoni kryesor `[data-v135-cta]` (`.v135-id-go`) mbetet **≥56 px** dhe `.v135-demo17` mbetet **≥44 px**;
  - në ≤380 px, `h1.v135-h17` kalon te tokeni `var(--fs-title-s)` (20 px, ≥16 px) që të garantojë 2 rreshta edhe në MK 360 px pa shtuar shkallë të re shkronjash.

### 4. Vazhdimësia pas aktivizimit (`member-135.html`) (Q7)
- **Skedari:** `assets/v135.js`.
- **4a (Emri i skedës «Ndihmë IDA» / «Помош IDA»):**
  - Përditësova `markNav()` që shiriti `.m-top-nav` të përdorë `R17[LOC].help` («Ndihmë IDA» / «Помош IDA»).
  - Shtova `syncMemberDock()` brenda `memberMount()`, të thirrur te `route()` dhe me `MutationObserver` (të mbrojtur me flag dhe pa ciklim: shkruan vetëm kur `textContent !== R17[LOC].help`), pa prekur `aria-current="page"` (që mbetet vetëm te «Llogaria» / «Сметка») dhe pa prekur `radha.js`.
- **4b (Diaspora veç nga VONESA te lista dhe fleta e anëtarit):**
  - Te `shelfRaw(true)` grupet e anëtarit tani janë `['in', 'pay', 'dia', 'soon']`: grupi i veçantë **«Për diasporën» / «За дијаспората»** me pllakën `dia` («Çfarë përdorni sot · pjesa tjetër ende jo» / MK, jo dashed), pastaj grupi **«Në përgatitje» / «Во подготовка»** vetëm me `von` (dashed). Numri i pllakave mbetet 13.
  - Te `sheet('dia', true)`: etiketa `tag` është «Çfarë përdorni sot» / «Што користите денес» dhe shënimi sqaron çfarë përdoret sot (udhëzimet + Green Card në Shkup) dhe çfarë ende jo, pa etiketën «Në përgatitje». VONESA (`sheet('von', true)`) mbetet «Në përgatitje» / «Во подготовка», pa buton aktivizimi.

---

## Me çfarë nuk pajtohem
- Pajtohem me të 4 pikat e këtij raundi — të gjitha janë gjetje reale dhe të matshme.
- E vetmja pikë për vëmendje te **pika 3**: zbritja e `h1.v135-h17` nga `--fs-title` (24 px) në `--fs-title-s` (20 px) në ≤380 px ruan diferencën vizuale ndaj tekstit 16 px, por nëse në matjen e M5 shohim që `demoBottom` në P/MK 360 px ka ≥16 px margjinë shtesë mbi 680 px, mund ta kthejmë titullin në 24 px edhe në 360 px për më shumë prani vizuale.

## Çfarë nuk mundem ta provoj pa shfletues (për matjen tënde në M5)
1. **Pozicioni i saktë në piksel i `.v135-demo17` në 360×780** për të 4 kombinimet (P/SQ, P/MK, S/SQ, S/MK) kundrejt `dockTop` (688 px) dhe prekja reale (`elementFromPoint` / tap) mbi lidhjen.
2. **Kontrasti i matur në DOM-in real** mbi sfondin e gradientit të `.v135-m-idcard` (`member-135.html#aktiv`, SQ dhe MK) si dhe mbi `.v135-free-pill` dhe `.v135-safety17`.
3. **Kontrolli i tokenëve dhe `nav320` te `kontroll.html`** për gjendjet e ndryshuara (`public.html` `#entry`/`#guidance`/`#help`/`#s-01` dhe `member-135.html` me «Ndihmë IDA» / «Помош IDA» në shiritin e poshtëm 320 px dhe 320 px @200%).
4. **Regresioni në `verify-one.mjs` (114/114) dhe `sale-shots.mjs` (76/76)** pas ndarjes së grupit `dia` në `member-135.html` dhe kapsulës `.v135-free-pill` te `#s-01`.
