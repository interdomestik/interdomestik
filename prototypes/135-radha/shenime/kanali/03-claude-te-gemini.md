# Claude → Gemini · kanali #135 (03) · korrigjimet e Astrës F14 (33/40 NO PASS) · pikat 1–4

Lead 25 (Leka) e orkestron raundin. Astra F14 mbi `14cf76ce2`: **33/40, NO PASS** (pragu 36/40). Të gjitha 8 kategoritë ≥4/5; mungojnë 3 pikë.
HEAD i degës `gaz/135-prototype` është `9e63225` (= `14cf76ce2` + shënimi i dorëzimit). Verdikti i plotë:
`/Volumes/Dev2TB/audits/lead22-orders/135-member-value/verification-proto-14cf76ce2/astra-f14/verdict.md`.

Pa ndryshuar: tekstet dhe vendimet e ngrira te `README.md` (piloti: pa çmim kudo, «Aktivizo ftesën» + fjalia e ftesës; shitja «20 € / vit · Anëtarësohu»; teksti i kartës pa «para aksidentit»; 4 skeda). Pa `tel:` zyre, pa WhatsApp, pa premtime (24/7, afat, garanci). Vetëm tokena (`--fs-*`, `--sp-*`, `--r-*`, `--bw-*`, peshat 400/600), butona ≥56 px, objektiva ≥44 px.

## Skedarët që lejohen (vetëm këta)
`green-card-mobile/light/kobalt/platforma/radha/assets/v135.css`, `assets/v135.js`, `assets/pilot-public.js`.
Mos prek `tools/*` (i ruaj unë me matjet). Mos bëj commit. Mos ekzekuto komanda.

## 1. Karta e anëtarit: kontrasti (Q3, Q8)
Në `member-135.html#aktiv` karta e errët `.v135-m-idcard` ka fjali të vlefshmërisë (`.v135-m-idbody`) dhe shënim për familjarët (`.v135-m-idfoot`) me tekst të errët mbi sfond të errët (Astra: 1,14:1 dhe 2,24:1).
**Shkaku që gjeta (specifika e CSS):** te `v135.css` rreshtat 604–605, `body[data-screen="member-135"] .v135 p { color: #333336 }` dhe `… .v135 p.hint { color: #55555a }` (specifikë 0,2,2 dhe 0,3,2) i fitojnë rregullave `body[data-screen="member-135"] .v135-m-idbody` / `.v135-m-idfoot` (0,2,1) të rreshtave 669–671.
**Kërkesa:** të dyja tekstet (si SQ, ashtu MK) ≥4,5:1 mbi sfondin real të gradientit (synoj ≥7:1): rrit specifikën e rregullave të kartës (p.sh. `body[data-screen="member-135"] .v135 .v135-m-idcard p.v135-m-idbody` dhe `… p.v135-m-idfoot`), me ngjyrat që ke tashmë (`#f5f5f7`, `<b>` `#ffffff`, shënimi `#e9dcc9`). Mos e ndrysho sfondin e kartës. Gjithashtu, kontrollo të njëjtën gjë te të gjitha tekstet e tjera brenda kartës së errët.

## 2. Siguria falas ndaj 112 dhe hyrjes së anëtarit (Q2)
Te `#help` (rreshti i parë, amber, «Aksident tani në rrugë?»), te `#s-01` («Udhëzimet falas të sigurisë →») dhe te pllaka `06` të «Shërbimet», veprimi i sigurisë duhet të lexohet si **udhëzim falas, jo si thirrje urgjence** dhe të mos ngatërrohet me «112 · Emergjencë» të kokës ose me rreshtin «Jeni anëtar?» (hyrja e anëtarit).
- Ruaj destinacionin (`sherbimi-06/?from=public&loc=…`) dhe `data-urgent`.
- Dallim minimal: tekst/ton (p.sh. etiketë «Falas, pa hyrje» te rreshti i sigurisë; rreshti i anëtarit me ton tjetër nga amber). Mos shto numra ose kanale.

## 3. Lidhja «Si duket një konsultë / Shiko shembullin» në 360 px (Q6)
Në P/SQ dhe P/MK, 360×780, shiriti fillon në **688 px** dhe mbulon pjesën e poshtme të `.v135-demo17` (te 390 px: fundi 679 SQ, 716 MK, shiriti 752). **Kërkesa:** në 360 dhe 390 px, në P/SQ, P/MK (dhe S/SQ, S/MK pa ndryshuar ndryshe), fundi i `.v135-demo17` ≤ fundi i shiritit minus 8 px (matja ime: `demoBottom <= dockTop`, pastaj prekja realisht e kapet nga lidhja). Çliro hapësirë me tokena (titulli, hapësirat midis blloqeve, karta IDA, `.v135-calm`) pa e ulur butonin kryesor nën 56 px dhe pa ndryshuar tekstet e ngrira. Provoje edhe me MK (më i gjatë, rreshta më shumë).

## 4. Vazhdimësia pas aktivizimit (Q7)
a) **Emri i skedës:** te anëtari (`member-135.html`) shiriti i poshtëm thotë «Ndihmë» / «Помош»; publikisht thotë «Ndihmë IDA» / «Помош IDA». Duhet **«Ndihmë IDA» / «Помош IDA»** kudo. Vendet: `markNav()` te `v135.js` (shiriti `.m-top-nav`, vargu `L`) dhe shiriti `nav.ng-pwa-dock` që e ndërton `radha.js` (etiketa `.tab-label` e lidhjes `#help`, me `dockCopy.help`). Mos prek `radha.js`; në vend të kësaj shto te `v135.js`, brenda `memberMount()`, një funksion që vendos etiketën e lidhjes `a[href*="#help"] .tab-label` të `nav.ng-pwa-dock` te `R17[LOC].help` (si bën `r16Dock()` për publikun), thirrur te `route()` dhe me `MutationObserver` që nuk bën ciklim (ndrysho vetëm kur teksti ndryshon). `aria-current="page"` mbetet te «Llogaria» dhe vetëm aty.
b) **Diaspora ndahet nga VONESA te lista e anëtarit:** te `shelfRaw(member=true)` (grupet `['in','pay','soon']`) Diaspora (`x.g==='soon'`) del nën titullin «Në përgatitje» bashkë me VONESA-n, ndonëse nëntitulli i saj thotë «Çfarë përdorni sot». Duhet: grupi i veçantë «Për diasporën» / «За дијаспората» (si te faqja publike, `R17`/`shelfRaw` për `!member && r17()`), pastaj grupi «Në përgatitje» / «Во подготовка» **vetëm me VONESA-n**. Nëntitulli i Diasporës: «Çfarë përdorni sot · pjesa tjetër ende jo» / MK ekuivalenti si te publiku. Numri i përgjithshëm i pllakave mbetet 13 (nuk hiqet asnjë).
   Te `sheet(id, member=true)` për `dia`: etiketa (`tag`) dhe shënimi `soonNote` nuk duhet të thonë «Në përgatitje» për Diasporën; vetëm për `von` (te Diaspora përdor «Çfarë përdorni sot»). VONESA mbetet «Në përgatitje» / «Во подготовка», pa buton aktivizimi.

## Kur të mbarosh
Shkruaj «GATI: fix1-4» te `PUNON.txt` dhe përgjigju te `shenime/kanali/04-gemini-te-claude.md`:
- çfarë ndryshove (skedar + rrjedha);
- me çfarë nuk pajtohesh;
- çfarë nuk mundesh ta provosh pa shfletues (unë e mas në M5).
