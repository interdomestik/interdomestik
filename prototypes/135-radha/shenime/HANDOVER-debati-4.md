# #135 · Handover për sesionin pasardhës (debati 4) · GAZ135 · 2026-12-11

Nga debati 3 (Claude Opus 5.5, GAZ135). Me pronarin flitet shqip dhe shkurt. **Lead 25 (Leka) është orkestruesi** dhe merr PR-në.

## Rregullat (të pandryshuara)
- Pa kod produkti te `apps/web`; pa ndryshime në SRS, pilot ose prodhim.
- Prototipi ka vetëm të dhëna sintetike.
- Asnjë test, server ose shfletues në M4; matjet bëhen vetëm në M5. Porta 4215 nuk ndërrohet.
- Simulimet janë këshillimore. Vendos prova me njerëz (5 SQ + 5 MK).
- Regjistri: `/Users/arbenlila/development/rc31-scratch/lead-gate/led.sh GAZ135 "…"` (rresht i shkurtër, hollësitë te referenca).
- Commit-et në repo duan formatin `chore(prototype): …`, me titull ≤100 shenja. Hook-et (sekretet, lint-staged, commitlint) nuk anashkalohen. `node_modules` i worktree-s është lidhje simbolike te checkout-i kryesor.

## Ku është gjithçka: VETËM këtu
- **Prototipi:** `prototypes/135-radha` në repo-n e produktit, dega **lokale** `gaz/135-prototype` (pa push), worktree `/Volumes/Dev2TB/development/interdomestik-crystal-home-worktrees/proto-135-radha`. HEAD **`14cf76ce2`**.
- **Faqja:** `green-card-mobile/light/kobalt/platforma/radha/public.html?pilot=shkup&loc=sq|mk#entry`.
  - Pa parametër hapet R17: `r17=P` për pilotin, `r17=S` për shitjen.
  - Rrjedha e anëtarit: `member-135.html#aktiv|oferta|dosja|lendimi|ndermjetesim|greencard`.
- **Kodi:** `assets/v135.js` (`R17`, `r17Hero`, `sheet`, `r16Dock`, `r17Back`, `diaView`, `vonView`), `assets/v135.css` (blloqet në fund, me tokena), `assets/pilot-public.js`, `assets/radha.js` (ikonat e shiritit).
- **Dokumentet:**
  - `README.md`: rregullat dhe vendimet e pronarit;
  - `shenime/DIZAJNI-FAQET-E-TJERA.md`: gjuha e dizajnit dhe radha e faqeve;
  - `shenime/SHERBIMET-F14-SRS.md`: debati `#help`/`#guidance` dhe vendimet;
  - `shenime/kanali/01…02`: kanali me Geminin.
- **Dosjet e vjetra nuk përdoren më:**
  - `135-member-value/g1-sale` (`gaz/135-sale`, R14–R17m);
  - `g1-one`;
  - `g1-v15-anetari` (Gemini IDE).
  - Gjendjet e Geminit janë ruajtur te dega `gaz/135-gemini-2026-12-11`.
  - Lead 25 ka ndaluar punën te `gaz/135-sale`, me vendim të pronarit «vetëm repo».

## Matja: porta
```bash
bash prototypes/135-radha/tools/mat.sh
```
(nga rrënja e worktree-s; shërben sha-në në M5 përmes route-it; provat te `135-member-value/verification-proto-<sha>/`)
- **`faqjaEPare`:** `tools/sale-shots.mjs`, me 88 kontrolle. Bazohet te suita R17m e Lead 25 (76 kontrolle) dhe ka këto shtesa:
  - `default17`: faqja pa parametër hapet si R17;
  - kontakti;
  - `honest17`: pa `tel:` zyre ose WhatsApp të rremë, kontrasti i butonave ≥4,5:1, «Shiko shembullin» mbi shirit.
- **`rrjedha`:** `tools/verify-one.mjs`, me 114 kontrolle dhe WP-18.
- **`kontroll`:** `tools/kontroll-one.mjs`, `kontroll.html`, porta e tokenëve.
- **Gjendja te `14cf76ce2`:** faqja e parë 88/88, rrjedha 114/114, kontroll 0 dështime.
- **F14:** Astra (`gpt-6.2-astra`, high, `--sandbox read-only`), me rubrikën `tools/f14-verification.md`. Rubrika ka 4 skeda shiriti, me vendim të Lead 25 dhe pronarit. Pragu: ≥36/40 dhe ≥4/5 për Q1–Q8.
  - Komanda: `cd <dosja e provës> && CODEX_HOME=/Volumes/Dev2TB/audits/direction-2026-11-13/review/codex-home codex exec --strict-config --ignore-rules --ephemeral --skip-git-repo-check --disable image_generation --sandbox read-only -c 'web_search="disabled"' -m gpt-6.2-astra -c model_reasoning_effort=high -C <dosja> -o <dosja>/verdict.md - < brief.md`.
  - Shembull i dosjes: `verification-proto-f917f5c18/astra-f14/`.

## Historiku i F14
| Kandidati | Nota | Shënim |
| --- | --- | --- |
| R15 `7aad13d` (g1-sale) | 36/40 PASS | |
| R17 `0ac27ef` | 31/40 | |
| R17m `1b1faab` (Lead 25) | **38/40 PASS** | Korrigjimet u morën në repo. |
| Repo `f917f5c18` | **30/40 NO PASS** | Shkaqet: numri i telefonit i rremë dhe i thirrshëm, WhatsApp, butoni i bardhë me kontrast 1,09:1 te «Shërbimet», Diaspora «Në përgatitje», VONESA «Së shpejti» te anëtari, «Anëtarët kanë zbritje». |
| Repo **`14cf76ce2`** | **ende pa Astra** | I ka të gjitha korrigjimet: Gemini (`1a76e200e`) dhe Claude (`18c76a306`, `ba282e00f`, `14cf76ce2`). |

## Hapi i parë për sesionin pasardhës
1. **Astra F14 mbi `14cf76ce2`.** Mblidh dosjen si te `verification-proto-f917f5c18/astra-f14` (shots, `sale-results.json`, `v135-results.json`, `kontroll-result.json`, `src/`, `tools/f14-verification.md`, `verdict-135.md`, `SHERBIMET-F14-SRS.md`).
2. **Nëse ≥36/40:**
   - shkruaje në regjistër;
   - shtyje degën `gaz/135-prototype` dhe hap PR-në si draft. Mesazhi: «prototip statik, të dhëna sintetike, jo pjesë e `apps/web`»;
   - dërgoja Lead 25-ës për portat dhe bashkimin.
   - Kujdes: `repo:size:check` kërkon caktim kufiri (rreth 5,3 MB, 227 skedarë); vendos Lead 25.
   - `.prettierignore` dhe `cspell.json` e përjashtojnë tashmë `prototypes/**`.
3. **Nëse <36/40:** korrigjimet e pamjes i kalojnë Geminit përmes kanalit, ndërsa portat i rregullon Claude.

## Gemini (dizajneri)
- **Kanali i drejtpërdrejtë:** Gemini CLI, biseda **`f22dc4e5-5698-453a-8184-9c810cab72b8`** (Gemini 4 Neon). Thirrja, nga dosja `prototypes/135-radha`:
  `agy -r f22dc4e5-… -p "<mesazhi>" --add-dir <dosja> --mode accept-edits --model gemini-4-neon-high --sandbox --settings '{"permissions":{"allow":["read_file","list_dir","grep_search","find_by_name","view_file","codebase_search"]}}' --output-format json --print-timeout 0`.
  - Pa leje leximi, modaliteti pa ndërfaqe e refuzon leximin.
  - Mos përdor `--dangerously-skip-permissions`.
  - Mesazhet shkruhen te `shenime/kanali/NN-…md`. Gemini përgjigjet atje dhe shënon «GATI: …» te `PUNON.txt`.
  - Gemini nuk bën commit; commit-in e bën Claude.
- **Biseda e IDE-së `193d4b75-…`** (Antigravity) nuk arrihet nga CLI-ja («trajectory not found»). Pronari mund t'i flasë drejtpërdrejt. Para çdo shkrimi kontrollo `PUNON.txt`, që mos shkruajnë dy njëkohësisht.
- **Radha e faqeve:**
  - bërë: faqja e parë, rrjedha e anëtarit (pamja), «Shërbimet», `#help`;
  - mbeten: fletët `#s-*` te `sheet()`, diaspora/VONESA, udhëzimet `#car|#injury|#home|#greencard|#other`, `#demo`, `member-join`, `sherbimi-01…10`.

## Vendimet e pronarit, të ngrira (te README)
- **Piloti:** pa çmim kudo, butoni «Aktivizo ftesën» dhe fjalia «Keni marrë ftesë për pilotin IDA? Aktivizojeni këtu.»
- **Shitja:** «20 € / vit · Anëtarësohu».
- **Koka dhe shiriti:** «112 · Emergjencë» në kokë; shiriti me 4 skeda: Ballina · Shërbimet · Ndihmë IDA · Llogaria.
- **Pllakat:** Aksident me automjet · Dëm në banesë (`#home`) · Lëndim · Diaspora.
- **VONESA:** nuk del në faqen e parë; kudo tjetër «Në përgatitje», kurrë «Së shpejti».
- **Tekste dhe fjalë:** pa garanci në pamjen e parë; pa «pronë», pa «13 shërbime»; teksti i kartës mbetet siç është («Jo, mbaje si është»).
- **Telefon/WhatsApp:** pa numër të rremë ose të thirrshëm. Pa numrin real të zyrës, nuk ka `tel:` dhe WhatsApp; mbetet vetëm «Kontakto zyrën →» (`#help`). Vendim i Lead 25.
- **Diaspora:** pllakë «Çfarë përdorni sot»; nuk paraqitet si e gatshme.
- **Kur pronari të jetë i kënaqur me prototipin, kalon në WP-18.**

## Pret pronarin
1. Numri real i zyrës së Shkupit, ose miratimi i fletës sintetike `#help-kanal`, për «Telefono»/WhatsApp. Gemini ka rezervë dizajni: `#help` pa kanal duket bosh.
2. Kanali i ankesave te `#help`: nuk është përcaktuar, ndaj nuk shpiket.
3. Prova me njerëz 5 SQ + 5 MK. Kiti `cikli/prova-r15-njerez.md` duhet përditësuar me URL-në e repo-s dhe tekstin e ftesës; duhen pjesëmarrësit dhe vendi ku shërbehet në M5.
4. Kalimi në WP-18.
