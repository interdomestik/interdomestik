# #135 · Prototipi i përbashkët: dizajni dhe funksioni në një vend

> **Vetëm prototip, me të dhëna sintetike.** Ky nuk është kod produkti dhe nuk ndërtohet, nuk testohet dhe nuk publikohet me `apps/web`.
> Pronari, 2026-12-11: «Kur të jemi të kënaqur me dizajnin e prototipit, e kalojmë në WP-18.» Deri atëherë, ndryshimet e prototipit bëhen vetëm këtu.

**Origjina:** repo-ja lokale e prototipit, dega `gaz/135-one` (`3397ce3` + korrigjimet e rrugës drejt R17).
- Mbahet vetëm kopja kanonike `green-card-mobile/light/kobalt/…`, me faqet e shërbimeve `sherbimi-01…10`.
- Tetë kopjet e tjera të temave (baza, kumbull, dark…) janë hequr.
- Tema dhe paleta janë fiksuar te `light/kobalt`, që asnjë lidhje të mos çojë te dizajni i vjetër.

Pronari, 2026-12-11: «një prototip për nga dizajni dhe funksioni», me kontrollin F14. Këtu punojnë bashkë **Gemini (dizajni), Claude dhe Codex**.

- **Folderi:** `/Volumes/Dev2TB/development/interdomestik-crystal-home-worktrees/proto-135-radha/prototypes/135-radha`
- **Dega:** `gaz/135-prototype` në repo-n Interdomestik (pas bashkimit: `main`). Ky është vendi i vetëm i prototipit; dosjet e vjetra jashtë repos (`g1-sale`, `g1-v15-anetari`, `g1-one`) nuk përdoren më.
- **Faqja:** `green-card-mobile/light/kobalt/platforma/radha/public.html?pilot=shkup&loc=sq|mk#entry`. Pa parametër, hapet dizajni me kartë (R17). Piloti është `r17=P`, shitja testuese `r17=S`.
- **Rrjedha e anëtarit:** `member-135.html#aktiv|oferta|dosja|lendimi|ndermjetesim|greencard`. Kjo ka kaluar F14 me 40/40 te `79c5670` dhe është pjesë e kësaj dege.
- **Kodi i faqes së parë:**
  - `assets/v135.js`: `R17`, `r17Hero`, `r16Dock` (koka, shiriti, kthimi), `sheet()` (faqet e shërbimeve);
  - `assets/v135.css`: rregullat `[data-v135-r17]` në fund;
  - `assets/pilot-public.js`.
- **Burimi i dizajnit:** puna e Geminit nga `g1-v15-anetari` është ruajtur në degën `gaz/135-gemini-2026-12-11` (`d70ba77`), pa e prekur folderin e tij. Dizajni me kartë dhe korrigjimet e rishikimeve janë sjellë këtu.

## Rregullat e punës së përbashkët
1. **Një shkrues njëherësh.** Para se të ndryshosh, shkruaj te `PUNON.txt` emrin dhe skedarët. Pas commit-it, fshije rreshtin.
2. **Commit pas çdo ndryshimi**, me parashtesë: `gemini:`, `claude:` ose `codex:`. Mos lër punë pa commit në fund të radhës.
3. **Pa product code, pa SRS/pilot/prodhim.** Ky është prototip me të dhëna sintetike.
4. **Asnjë test, server ose shfletues në M4.** Matjet bëhen vetëm në M5. Porta 4215 nuk ndërrohet.
5. **Pa burime të jashtme.** Nuk lejohen Google Fonts, CDN apo analytics: prototipi punon pa internet dhe nuk i dërgon askujt të dhëna të vizitorit.

## Vendimet e pronarit që nuk ndryshohen pa të
- Piloti nuk tregon çmim, as te faqja e parë, as te «Shërbimet». Butoni i pilotit është «Aktivizo ftesën», me fjalinë «Keni marrë ftesë për pilotin IDA? Aktivizojeni këtu.»
- Shitja tregon «20 € / vit» dhe butonin «Anëtarësohu».
- «112 · Emergjencë» qëndron në kokë, ndërsa «Ndihmë IDA» është skeda e ndihmës.
- Pllakat janë: Aksident me automjet · Dëm në banesë · Lëndim · Diaspora. **Vonesa e fluturimit nuk del në faqen e parë** derisa produkti të jetë gati; kudo tjetër shënohet «Në përgatitje», kurrë «Së shpejti».
- Garancia nuk del në pamjen e parë; tregohet më vonë.
- Nuk përdoren «pronë», «13 shërbime», 24/7, ardhje, tërheqje, mbulim prapaveprues, diagnozë ose afat i premtuar.
- Asnjë tekst nën 16 px në faqen e parë. Butonat duhet të jenë ≥48 px dhe mbi shiritin në 390 dhe 360 px. Në 320 px me tekst 200% nuk lejohet lëvizje horizontale.

## Porta: si matet
```bash
bash prototypes/135-radha/tools/mat.sh
```
Skripti mat HEAD-in në M5 dhe jep tre rezultate:
- `faqjaEPare`: kontrollet e faqes së parë;
- `rrjedha`: 84 kontrollet e rrjedhës së anëtarit;
- `kontroll`: `kontroll.html`.
Provat ruhen te `verification-<sha>/one/`.

Pas matjes, notën F14 e jep **Astra** (gpt-6.2-astra, vetëm lexim, nga Claude ose Codex). Pragu: ≥36/40 dhe ≥4/5 në çdo kategori. Testet sintetike janë këshillimore. Fjalën e fundit e ka prova me 5 SQ + 5 MK (`cikli/prova-r15-njerez.md`).
