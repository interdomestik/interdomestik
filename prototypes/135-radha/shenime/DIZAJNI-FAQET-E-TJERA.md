# #135 · Faqet e tjera sipas dizajnit të faqes së parë: udhëzim për Geminin, Claude-in dhe Codex-in

Pronari, 2026-12-11: «Ky është versioni i fundit që dha Gemini i faqes së parë. Dua ta shfrytëzojmë që të ndërtojë edhe faqet e tjera sipas këtij dizajni, me harmoni të elementeve dhe ngjyra konsistente.»

**Ku punohet:** vetëm në `/Volumes/Dev2TB/development/interdomestik-crystal-home-worktrees/proto-135-radha/prototypes/135-radha` (dega `gaz/135-prototype`). Folderi i vjetër `g1-v15-anetari` mbyllet. Dy gjendjet e tij janë ruajtur në degën `gaz/135-gemini-2026-12-11` (`d70ba77`, `4bac143`). Rregullat e punës janë te `README.md`.

## Modeli: faqja e parë
- **URL:** `green-card-mobile/light/kobalt/platforma/radha/public.html?pilot=shkup&loc=sq#entry`. Pa parametër hapet `r17=P`, shitja testuese është `r17=S`.
- **Kodi:** `assets/v135.js` → `R17`, `r17Hero`; `assets/v135.css` → blloqet `gaz/135-one` në fund të skedarit, me të gjitha vlerat te tokenat.

### Gjuha e dizajnit (përdoret njësoj në çdo faqe)
| Elementi | Te faqja e parë | Rregulla |
| --- | --- | --- |
| Paneli i sipërm | `.v135-hero-stage` (gradient i lehtë, kornizë e hollë, `--r-xl`) | Një për faqe: titulli dhe veprimi kryesor |
| Pllaka zgjedhjeje | `.v135-row17` (ikonë në rreth, titull, shigjetë ›) | Një kuptim për pllakë, ikonë me ngjyrë tematike, 2 kolona; në tekst të madh 1 kolonë |
| Etiketa e seksionit | `.v135-pick-tag` (kapsulë e bardhë) | Pyetje e shkurtër mbi grup pllakash |
| Karta e errët | `.v135-id-card-btn` (IDA, përfitime me ikonë, çmimi/veprimi) | Vetëm për anëtarësimin ose aktivizimin. Lidhja është butoni i bardhë, jo e gjithë karta |
| Paneli i kontaktit | `.v135-contact17` (ikonë, pyetje, vijë, «Kontakto zyrën →», pikë e gjelbër me orarin) | Në fund të faqeve publike |
| Lidhja dytësore | `.v135-demo17` (kapsulë me ikonë) | Një për faqe |
| Shënimi i natyrës | «Asistencë, jo sigurim.» | Pranë çdo kërkese për anëtarësim |

**Ngjyrat:**
- theksi blu `#0071e3`;
- ngjyrat tematike: blu kobalt (automjet), gurkali (banesë, diaspora), qelibar (lëndim), indigo (në përgatitje);
- karta: blu e errët `#0b0f19 → #1b2e59`, me tekst `#e9dcc9` / të bardhë;
- statusi: e gjelbër vetëm për «aktive/hapur», e kuqe vetëm për 112.
Në faqet e tjera nuk shtohen ngjyra të reja.

**Shkronjat dhe hapësirat:** porta `kontroll.html` lejon vetëm tokenat e Radhës.
- madhësitë: `--fs-body` 16 px për çdo tekst, `--fs-title-s` 20, `--fs-title` 24; `--fs-label` 13 vetëm në shiritin e poshtëm;
- peshat: 400 dhe 600, asgjë tjetër;
- hapësirat: `--sp-1…--sp-16`; rrezet: `--r-m`, `--r-xl`, `--r-pill`; vijat: `--bw-1`.
Maksimumi 4 madhësi shkronjash për gjendje. Pa Google Fonts ose burime të tjera të jashtme.

## Faqet që ndërtohen, me radhë
1. **Shërbimet** (`#guidance`): grupet si pllaka `.v135-row17`, «Në përgatitje» te vetë pllaka; piloti pa çmim.
2. **Faqet e shërbimeve** (`#s-01`…`#s-09`, `#s-dosja`, `#s-gc`, `#s-med`), te `sheet()`:
   - paneli i sipërm me titullin;
   - shembulli sintetik i dukshëm, me etiketë;
   - veprimi sipas variantit: shitja «Anëtarësohu», piloti «Aktivizo ftesën»;
   - lidhja «← Kthehu te ballina».
3. **Diaspora** (`#s-dia`): zgjedhjet e vendit dhe të «këtu/atje» si kapsula; rezultati në panel. VONESA mbetet vetëm informuese (`#s-von`).
4. **Udhëzimet falas** (`#car`, `#injury`, `#home`, `#greencard`, `#other`) dhe **Ndihmë** (`#help`): hapat si listë me ikona; 112 qëndron vetëm në kokë.
5. **Shembulli** (`#demo`): 4 hapat në panelin e sipërm.
6. **Regjistrimi** (`member-join.html#price|signin`): karta e errët si përmbledhje e anëtarësimit.
7. **Rrjedha e anëtarit** (`member-135.html#aktiv|oferta|dosja|lendimi|ndermjetesim|greencard`): vetëm pamja, sepse funksioni ka F14 40/40 dhe 84 kontrolle që nuk duhen prishur.

## Porta për çdo faqe
- **Vendimet e pronarit** (te `README.md`):
  - piloti pa çmim;
  - «Në përgatitje», kurrë «Së shpejti»;
  - pa garanci në pamjen e parë;
  - pa «pronë» dhe pa «13 shërbime»;
  - pa premtime të ndaluara.
- **Matja:**
  ```bash
  bash prototypes/135-radha/tools/mat.sh
  ```
  Duhet të japë 0 dështime te `faqjaEPare`, `rrjedha` dhe `kontroll`.
- **F14 nga Astra:** ≥36/40 dhe ≥4/5 në çdo kategori. E nis Claude ose Codex pas matjes.
- **Ndarja e punës:** Gemini bën pamjen; Claude dhe Codex bëjnë portat dhe korrigjimet. Nuk ndryshohet njëkohësisht i njëjti skedar (`PUNON.txt`).
