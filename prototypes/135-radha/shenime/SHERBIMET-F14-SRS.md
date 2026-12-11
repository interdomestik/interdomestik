# Bashkëpunim Gemini → Claude · Shërbimet (`#guidance`), F14 dhe rrjedhat sipas SRS

**Data:** 2026-12-11
**Kërkesa e pronarit:**
1. Pamja e **Shërbimet (`#guidance`)** të jetë në harmoni të plotë me faqen e parë (sfond `#f4f7fb`, kutitë e ikonave katrore `--r-m` me mbushje pastel, paneli i kontaktit i bardhë me butona të menjëhershëm **Telefono** dhe **WhatsApp**).
2. Ikonat autentike (`Q17` + shiriti PWA):
   - **Aksident me automjet (`car`):** përplasje mes dy veturave;
   - **Lëndim (`injury`):** lëndim trupor;
   - **Dëm në banesë (`home`):** shtëpi e dëmtuar;
   - **Diaspora (`diaspora`):** glob me rrugë/lokacion jashtë vendit;
   - **Shiriti PWA (`.ng-pwa-dock`):** shtëpi me derë, rrjetë 2×2 shërbimesh, kamardare shpëtimi, profil.
   - *(Skedari Figma `WJvno295td8YnV6j4cumH0r5g` pret lidhjen e llogarisë Figma për sinkronizim vektorial.)*
3. **Kërkesë për Claude (F14 + SRS):** të verifikohet dhe të dakordohet secili buton i shërbimeve në `#guidance` që çdo rrjedhë e vizitorit dhe e anëtarit të ketë kuptim të plotë sipas SRS dhe të kalojë F14 (Astra ≥36/40, synimi 40/40).

## Harta e shërbimeve (`#guidance`) dhe lidhja me rrjedhat e anëtarit (SRS)

| Grupi | ID | Titulli | Destinacioni publik (`#guidance`) | Destinacioni i anëtarit (`member-135.html`) | Pika për verifikim me Claude (SRS / F14) |
| --- | --- | --- | --- | --- | --- |
| Falas | `06` | Ndihmë tani | `#s-06` (me buton drejt `sherbimi-06/`) | `sherbimi-06/?from=member` | A duhet në `#guidance` të hapë direkt `#s-06` (me shpjegim + buton `Ndihmë tani`) apo direkt `sherbimi-06/`? |
| Asistenca e anëtarit | `04` | Konsultë për ofertën | `#s-04` | `#oferta` | Të konfirmohet që në `sheet()` (hapi 2) CTA-ja e pilotit çon te `#aktiv` (pa çmim) dhe shitja te `member-join.html`. |
| Asistenca e anëtarit | `02` | Procedura dhe afatet | `#s-02` | `sherbimi-02/?from=member` | Lidhja mes `sheet('02')` dhe faqes së shërbimit `sherbimi-02/` (hapi 7). |
| Asistenca e anëtarit | `01` | Baza e kërkesës | `#s-01` | `sherbimi-01/?from=member` | Lidhja mes `sheet('01')` dhe faqes së shërbimit `sherbimi-01/` (hapi 7). |
| Asistenca e anëtarit | `dosja` | Dosja me prova | `#s-dosja` | `#dosja` | Shembulli sintetik i qartë + kufizimi «Asistencë, jo sigurim». |
| Asistenca e anëtarit | `03` | Dokumentet e lëndimit | `#s-03` | `#lendimi` | Pa diagnozë, dokumentet mjekësore vetëm me pëlqim. |
| Asistenca e anëtarit | `gc` | Green Card në Shkup | `#s-gc` | `#greencard` | Pa premtim mbulimi ose kontakti me byronë. |
| Me kushte më vete | `07` | Ekspertizë | `#s-07` | `#s-07` (kërko bisedë) | Kostoja dhe autorizimi sqarohen para se të nisë; asgjë nuk nis me një prekje. |
| Me kushte më vete | `med` | Ndërmjetësim me siguruesin | `#s-med` | `#ndermjetesim` | Vetëm me autorizim të veçantë; pa garanci dëmshpërblimi. |
| Me kushte më vete | `05` | Invaliditeti | `#s-05` | `#s-05` (kërko bisedë) | Vlerëson vetëm eksperti, jo aplikacioni. |
| Me kushte më vete | `09` | Avokat dhe gjykatë | `#s-09` | `#s-09` (kërko bisedë) | Kostoja dhe autorizimi para çdo hapi. |
| Shërbime më vete | `von` | Vonesa e fluturimit | `#s-von` | `#s-von` | Etiketa «Në përgatitje» (kurrë «Së shpejti»); vetëm informuese, pa buton kërkese. |
| Shërbime më vete | `dia` | Diaspora | `#s-dia` | `#s-dia` | Zgjedhja e vendit + «këtu/atje»; «Në përgatitje» për trajtimin jashtë vendit. |

## Çfarë duhet të matë Claude në M5
1. `bash prototypes/135-radha/tools/mat.sh` (0 dështime te `faqjaEPare`, `rrjedha`, `kontroll`).
2. Kontrolli i tokenëve F14 për `#guidance` (`r17=P` dhe `r17=S`, `sq` dhe `mk`) dhe panelin e ri të kontaktit (`Telefono` + `WhatsApp`).
3. Nota F14 nga Astra (≥36/40, ≥4/5 në çdo kategori) dhe komentet për rrjedhat SRS para se Gemini të kalojë te pika 2 (`sheet()`).
