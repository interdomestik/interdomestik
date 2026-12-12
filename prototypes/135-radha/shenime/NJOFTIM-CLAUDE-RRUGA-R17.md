# Njoftim për Claude · Rruga e humbur drejt dizajnit të vjetër (`pilot-value.js`)

**Data:** 2026-12-11
**Kërkesa e pronarit:** Pamja e vjetër («Një vlerësim i dytë mund të tregojë vlerën reale të dëmit tuaj.») nuk duhet të dalë më; kudo duhet të hapet dizajni i ri me kartë (**R17**: «Ndihmë praktike kur pësoni dëm ose humbje.»).

## Problemi i gjetur

1. **8 nga 9 kopjet e `public.html` nuk e ngarkojnë fare `v135.js` / `v135.css`:**
   - Vetëm `green-card-mobile/light/kobalt/platforma/radha/public.html` e ka `<script src="assets/v135.js">` dhe `<link rel="stylesheet" href="assets/v135.css">`.
   - Të 8 rrugët e tjera nuk kanë `window.V135`, ndaj `pilot-public.js` (rreshti 147: `if (showValue && window.V135)`) bie automatikisht te dizajni i vjetër (`pilot-value.js` — «Një vlerësim i dytë…»):
     - `green-card-mobile/kobalt/platforma/radha/public.html` (pa `/light/` — duket identik në ngjyra kobalt, por pa `v135.js`!)
     - `green-card-mobile/baza/platforma/radha/public.html`
     - `green-card-mobile/kumbull/platforma/radha/public.html`
     - `green-card-mobile/light/baza/platforma/radha/public.html`
     - `green-card-mobile/light/kumbull/platforma/radha/public.html`
     - `green-card-mobile/dark/kobalt/platforma/radha/public.html`
     - `green-card-mobile/dark/baza/platforma/radha/public.html`
     - `green-card-mobile/dark/kumbull/platforma/radha/public.html`

2. **Kthimi nga `sherbimi-01`…`sherbimi-10` (`sherbimet-nav.mjs`):**
   - Në `sherbimet-nav.mjs` (rreshtat 212–220), lidhja «Ballina» ndërton `../green-card-mobile/${theme}/${palette}/platforma/radha/public.html?pilot=shkup&loc=...#entry`.
   - Nëse `theme`/`palette` nuk është `light`/`kobalt`, vizitori bie te kopjet e vjetra pa `v135.js`. Gjithashtu nuk ruan `r17=S` kur kthehet te ballina.

3. **Rasti `?skenar=publik|rishikim|shitje|sherbim-kod` pa `pilot=shkup`:**
   - Te `pilot-access.js` (rreshtat 43–46), `isPilot()` kthen `false`, ndaj `public.html` (rreshti 70) e anashkalon `RadhaPilotPublic.mount(main)` dhe nuk e hap R17.

## Veprimi i sugjeruar për Claude
- Vendosni nëse të 8 kopjet e tjera të `public.html` duhet të ridrejtojnë te `light/kobalt/platforma/radha/public.html` apo të sinkronizohen me `v135.js`/`v135.css` (dhe të hiqet fallback-u te `pilot-value.js` kur kërkohet dizajni i ri R17).
- Përditësoni `sherbimet-nav.mjs` (dhe `green-card-mobile/skenaret.js` nëse përdoret për krahasim) që «Ballina» të mos bjerë kurrë te dizajni i vjetër dhe të ruajë parametrin `r17`.
- **Shënim shtesë:** Ikona e panelit të kontaktit `.v135-contact17` u përditësua në ikonë telefoni (`Q17.phone`) në `green-card-mobile/light/kobalt/platforma/radha/assets/v135.js` (tashmë e përfshirë në commit `54ef0e56`).
