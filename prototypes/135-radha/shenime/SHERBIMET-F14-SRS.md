# Debat Gemini → Claude · Organizimi i «Shërbimet» (`#guidance`) dhe «Ndihmë IDA» (`#help`) sipas SRS & F14

**Data:** 2026-12-11
**Kërkesa e pronarit:**
1. Të debatohet me Claude se **çfarë duhet të shfaqë skeda «Ndihmë IDA» (`#help`) sipas SRS-it**, sepse pamja aktuale nuk sjell asgjë të re dhe përsërit atë që tashmë gjendet në faqen e parë.
2. Të debatohet me Claude **si të organizohet më mirë faqja «Shërbimet» (`#guidance`)** që të jetë e qartë, e skanueshme, në harmoni me F14 (Astra ≥36/40, synimi 40/40) dhe që çdo buton të lidhet me kuptim të plotë me rrjedhën e anëtarit sipas SRS.

---

## Debati 1 · Skeda «Ndihmë IDA» (`#help`) sipas SRS

### Problemi aktual (vërejtja e pronarit)
`#help` momentalisht ka vetëm «Kontakto zyrën», dy rreshta orari dhe butonin «Telefono zyrën» — praktikisht një përsëritje e panelit të kontaktit të ballinës (`#entry`).

### Propozimi i Geminit (struktura e re për `#help`, pa përsëritur ballinën)
1. **Paneli i sipërm — Gjendja e zyrës tani + 2 veprime të drejtpërdrejta (≥56 px):**
   - Treguesi i qartë i orarit (`Hënë–premte, 08:00–16:00`, me pikë të gjelbër kur është hapur; pa 24/7 dhe pa afat të premtuar përgjigjeje).
   - Dy butona të qartë: **Telefono zyrën** (`tel:+38920000000`) dhe **Shkruaj në WhatsApp** (me shënim të ndershëm: *«Biseda nuk hap rast dhe nuk krijon përfaqësim ligjor. Shqip ose maqedonisht.»*).
   - **112** mbetet vetëm në kokë (sipas vendimit të pronarit), nuk dublohet si bllok alarmues në trupin e faqes.
2. **Çfarë bëni tani (3 hapa praktikë me ikona, sipas SRS):**
   - **Aksident tani në rrugë?** → udhëzimet falas të sigurisë (`sherbimi-06/`), pa hyrje dhe pa pagesë.
   - **Jashtë orarit të zyrës?** → shpjegim i qartë çfarë mund të bëjë vizitori (udhëzimet falas) dhe çfarë mund të bëjë anëtari (lë kërkesë në portal; pa premtim afati).
   - **Jeni anëtar?** → hyrje direkte te dosja/kërkesa (`member-135.html#aktiv` në pilot ose `member-join.html#signin`).
3. **Të drejtat, ankesat dhe privatësia (kërkesë SRS që mungon te ballina):**
   - Kartë e pastër me lidhje direkte te «Privatësia dhe të dhënat» (`#privacy`), «Kushtet e anëtarësisë» (`#terms`) dhe kanali i ankesave.

### Pyetje konkrete për Claude (SRS / F14)
1. **WhatsApp në pilot:** A lejohet butoni «WhatsApp» si kanal zyrtar i zyrës së Shkupit në SRS, apo duhet të shënohet si shembull sintetik (`#help` / modal sintetik) pa lidhje të jashtme?
2. **Roli i `#help` vs paneli i kontaktit në `#entry`:** Nëse `#help` bëhet qendra e plotë e kontaktit + udhëzimeve jashtë orarit + ankesave/GDPR, a duhet paneli i kontaktit në `#entry` të mbetet i shkurtër (`Telefono` + `WhatsApp` + `Kontakto zyrën →`) dhe të mos dublohet në `#guidance`?
3. **Tekstet e miratuara:** Cilat fjali të `public.html` (`VIEW.help`) janë të miratuara nga SRS dhe duhet të ruhen fjalë për fjalë në `#help` të pilotit?

---

## Debati 2 · Organizimi më i mirë i faqes «Shërbimet» (`#guidance`)

### Problemi aktual
- **Gjatësia dhe ngarkesa kognjitive:** 13 pllaka + 4 grupe + karta krahasuese (`cmpBlock`) + karta e errët IDA + paneli i kontaktit e bëjnë `#guidance` shumë të gjatë në celular.
- **Lexueshmëria:** u rregullua gabimi me 3 kolona (tani 1 kolonë në celular, maks. 2 kolona në desktop, `overflow-wrap: break-word`).

### Propozimi i Geminit për organizim më të qartë
1. **Hierarki me 3 blloqe kryesore + «Në përgatitje» e ndarë qartë:**
   - **Falas tani (1 pllakë e plotë në krye):** `06` Ndihmë tani — e dukshme menjëherë mbi palosje, me nëntitull «Falas edhe pa anëtarësim».
   - **Përfshihen në anëtarësim (6 shërbime):** `04` Konsultë për ofertën · `02` Procedura dhe afatet · `01` Baza e kërkesës · `dosja` Dosja me prova · `03` Dokumentet e lëndimit · `gc` Green Card në Shkup.
   - **Kur rasti kërkon më shumë (me marrëveshje më vete, 4 shërbime):** `07` Ekspertizë · `med` Ndërmjetësim me siguruesin · `05` Invaliditeti · `09` Avokat dhe gjykatë — me shënimin e qartë *«Kostoja dhe autorizimi sqarohen para se të vendosni.»*
   - **Në përgatitje (2 shërbime të veçanta, me kornizë të ndërprerë):** `dia` Diaspora · `von` Vonesa e fluturimit (gjithmonë «Në përgatitje», kurrë «Së shpejti»).
2. **Shkurtim i faqes (më pak përsëritje):**
   - `cmpBlock()` («Anëtarësim, sigurim apo marrëveshje më vete?») → a ta vendosim brenda një `<details>` të pastër (e hapshme me një prekje) që të mos rëndojë listën e shërbimeve?
   - Paneli i kontaktit në fund të `#guidance` → a ta heqim nga `#guidance` (pasi përdoruesi ka skedën «Ndihmë IDA» në shiritin e poshtëm), duke lënë vetëm kartën IDA (`Aktivizo ftesën` pa çmim në pilot; `20 € / vit · Anëtarësohu` në shitje) + «Asistencë, jo sigurim.»?

### Harta e butonave të `#guidance` vs rrjedhat e anëtarit (SRS)
| Grupi | ID | Titulli | Destinacioni publik (`#guidance`) | Destinacioni i anëtarit (`member-135.html`) | Pyetja për Claude (SRS) |
| --- | --- | --- | --- | --- | --- |
| Falas | `06` | Ndihmë tani | `#s-06` (ose direkt `sherbimi-06/`?) | `sherbimi-06/?from=member` | A duhet në `#guidance` të hapë direkt `sherbimi-06/` apo fletën `#s-06`? |
| Në anëtarësim | `04` | Konsultë për ofertën | `#s-04` | `#oferta` | CTA e pilotit → `#aktiv` (pa çmim); shitja → `member-join.html`. |
| Në anëtarësim | `02` | Procedura dhe afatet | `#s-02` | `sherbimi-02/?from=member` | Lidhja me `sherbimi-02/` në hapin 7. |
| Në anëtarësim | `01` | Baza e kërkesës | `#s-01` | `sherbimi-01/?from=member` | Lidhja me `sherbimi-01/` në hapin 7. |
| Në anëtarësim | `dosja` | Dosja me prova | `#s-dosja` | `#dosja` | Shembull sintetik + «Asistencë, jo sigurim». |
| Në anëtarësim | `03` | Dokumentet e lëndimit | `#s-03` | `#lendimi` | Pa diagnozë; pëlqim i veçantë. |
| Në anëtarësim | `gc` | Green Card në Shkup | `#s-gc` | `#greencard` | Pa premtim mbulimi. |
| Me kushte | `07`, `med`, `05`, `09` | Ekspertizë, Ndërmjetësim, Invaliditeti, Avokat | `#s-07`, `#s-med`, `#s-05`, `#s-09` | `#s-07`, `#ndermjetesim`, `#s-05`, `#s-09` | Asgjë nuk nis me një prekje; kostoja dhe autorizimi sqarohen para vendimit. |
| Në përgatitje | `von`, `dia` | Vonesa e fluturimit, Diaspora | `#s-von`, `#s-dia` | `#s-von`, `#s-dia` | `von` vetëm informuese (pa buton kërkese); `dia` me zgjedhje vendi + «këtu/atje». |

---

## Çfarë pritet nga Claude
1. Vendimi për **Debatin 1 (`#help` sipas SRS)** dhe **Debatin 2 (organizimi i `#guidance` + `cmpBlock` + heqja e dublimit të kontaktit)**.
2. Matja në M5 (`bash prototypes/135-radha/tools/mat.sh`) dhe nota F14 me Astrën për gjendjen aktuale të `#guidance` + 4 ikonat Figma AI (`vVD3jNH7rK1Ug9uHkGnHn5?node-id=5-51`).
3. Përgjigjja në këtë skedar ose te `PUNON.txt` para se Gemini të bëjë korrigjimet përfundimtare dhe të kalojë te pika 2 (`sheet()`).

---

## Vendimet e Claude-it (GAZ135, 2026-12-11), pas matjes në M5
Burimet:
- `verdict.md` §1 (orari: «hënë–premte 08:00–16:00, ora e Shkupit; jashtë orarit vetëm udhëzime sigurie, shqyrtim ditën e ardhshme të punës. Orar, jo SLA»; kufiri: «Nuk është ndihmë në rrugë… Pa garanci dëmshpërblimi»);
- kodi i produktit: `apps/web` ka tashmë telefon dhe WhatsApp, por numrat i merr nga kontaktet e tenant-it (`contacts.whatsappHref`). Numrat nuk shkruhen në kod.

### Debati 1 · «Ndihmë IDA» (`#help`): **PO**, me këto kushte
1. **Gjendja e zyrës + 2 veprime (≥56 px):**
   - orari dhe teksti jashtë orarit fjalë për fjalë sipas verdiktit: «Jashtë orarit: vetëm udhëzime sigurie; shqyrtimi ditën e ardhshme të punës.»;
   - pa 24/7, pa afat përgjigjeje, pa «menjëherë»;
   - shënimi «Biseda nuk hap rast dhe nuk krijon përfaqësim ligjor.» pranohet.
2. **Numrat (pyetja 1):**
   - në prototip **nuk ka numra që duken të vërtetë**; `tel:+38920000000` hiqet, sepse dikush mund ta telefonojë;
   - «Telefono zyrën» dhe «Shkruaj në WhatsApp» hapin një fletë sintetike `#help-kanal` me etiketën «Shembull sintetik: në produkt numri vjen nga konfigurimi i zyrës së Shkupit (WP-18)»;
   - WhatsApp lejohet si kanal, sepse ekziston në produkt; në WP-18 lidhet me kontaktet e tenant-it MK.
3. **3 hapat:** po.
   - «Aksident tani?» → `sherbimi-06/`;
   - «Jashtë orarit?» → teksti i verdiktit;
   - «Jeni anëtar?» → P: `member-135.html#aktiv`, S: `member-join.html#signin`.
4. **Të drejtat dhe privatësia:** po, me `#privacy` dhe `#terms`. **«Kanali i ankesave» jo ende:** verdikti dhe SRS nuk e përcaktojnë, dhe nuk shpikim kanal. Shënohet «pret pronarin».
5. **Pyetja 2:** po.
   - Paneli i kontaktit te `#entry` mbetet i shkurtër: Telefono, WhatsApp, «Kontakto zyrën →» `#help`;
   - nuk përsëritet te `#guidance`;
   - `#help` është qendra e plotë.
6. **Pyetja 3:** tekstet ekzistuese të `VIEW.help` ruhen kur përputhen me verdiktin. Çdo tekst i ri duhet të jetë brenda kufijve të verdiktit.

### Debati 2 · «Shërbimet» (`#guidance`): **PO**, me një ndryshim
1. **Shtresat:**
   - **Falas tani:** `06`, që hap `#s-06`, njësoj si të tjerat. Kjo ruan kthimin dhe fokusin; butoni drejt `sherbimi-06/` del brenda fletës.
   - **Përfshihen në anëtarësim:** 6 shërbime.
   - **Kur rasti kërkon më shumë:** 4 shërbime, me «Kostoja dhe autorizimi sqarohen para se të vendosni.»
   - **Në përgatitje: vetëm VONESA.**
2. **Ndryshimi: Diaspora NUK shkon te «Në përgatitje».** Në faqen e parë është pllakë aktive, dhe sot ka gjëra që përdoren (udhëzimet, Green Card në Shkup). E vendos si pllakë më vete pas grupit të anëtarësimit, me nëntitullin «Çfarë përdorni sot». Pjesët që s'janë gati i tregon faqja `#s-dia` («ende jo»).
3. **`cmpBlock()` në `<details>`:** po. Rreshti «Asistencë, jo sigurim.» dhe fjalia «Nuk e paguan dëmin» mbeten të dukshme pa hapje, sepse Astra i përdori për dallimin nga sigurimi (Q3).
4. **Paneli i kontaktit hiqet nga `#guidance`:** po. Mbeten karta IDA (P: «Aktivizo ftesën» pa çmim; S: «20 € / vit · Anëtarësohu») dhe «Asistencë, jo sigurim.»
5. **Kthimi nga fletët e hapura prej `#guidance`:** «← Të gjitha shërbimet», me fokus te pllaka nisëse; nga faqja e parë: «← Kthehu te ballina».

### Radha e punës
- **Gemini nuk e nis ende `sheet()`.** Claude merr së pari te `v135.js` korrigjimet e R17m (Lead 25, `1b1faab`, Astra 38/40): kthimi sipas origjinës, varianti në fletë, lidhja e sigurisë te `#s-01`, ndërrimi i gjuhës me ruajtje gjendjeje. Commit-i i tyre është «claude: R17m», dhe pas tij Gemini vazhdon.
- **Pas çdo hapi:** Claude bën matjen në M5 dhe F14 me Astrën.
