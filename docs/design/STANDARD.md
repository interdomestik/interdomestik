# Interdomestik design standard, version 1.0, 23 December 2026

**One stable rule for the whole platform.** Reference: [`prototype/R5.4.html`](prototype/R5.4.html); its style block holds the exact values. Pass list for every screen: F14, kept with the project lead and not repeated here.

**Official base, checked 23 December 2026.** WCAG 2.2 AA (3.0 is a draft and does not apply). EN 301 549 V4.1.1, September 2026, which takes over WCAG 2.2 AA; its citation in the EU Official Journal is not verified. Core Web Vitals at p75: LCP 2.5 s, INP 200 ms, CLS 0.1. Token names follow the grouping of the Design Tokens format 2025.10 (Community Group report, not a W3C standard); no new dependency.

## 1. The idea

Every page answers: where am I, who acts now, what happened to my last action. One thing leads; the rest is quiet. **Blue means "you can act". Green means "in order". Amber means "look". Red means "failed".** There is no colour per role: the name beside the logo tells the audience. Colour never carries meaning alone.

## 2. Tokens (`packages/ui/src/styles/wp18-theme.css`)

| Token                                                                                                          | Value                                                                                                                   | Against main                                                                     |
| -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `--background`, `--surface`, `--foreground`, `--muted*`, `--border*`, `--primary*`, `--success*`, `--warning*` | as in the public theme                                                                                                  | stay                                                                             |
| staff block (green `--primary`, `--ring`, `--background`)                                                      | removed                                                                                                                 | **changes**: staff gets blue                                                     |
| `--radius` (buttons, fields, filters)                                                                          | 14 px everywhere                                                                                                        | **changes** from 12 and 13                                                       |
| `--radius-panel` 20 px, `--radius-sheet` 28 px                                                                 | two more, no others; pills and circular marks are round, a part nested in a control has the outer radius less its inset | **new**                                                                          |
| `--primary-mark`                                                                                               | current place, "your turn"                                                                                              | **new**, replaces local values                                                   |
| `--brand-deep`, `--brand-mint`                                                                                 | public accident card and closing action only                                                                            | **new**, named from the hero                                                     |
| `--font-sans`, `--font-display`                                                                                | Onest for both                                                                                                          | **changes** from Geist                                                           |
| foundation `:root` in `globals.css`                                                                            | takes the values above                                                                                                  | **changes last**, when no page needs the old look; then the scope attribute goes |

Type: display (home only) 36 to 76; long display 32 to 52; page title 28 / 36, office 28 / 32; section 20 / 22; public section 28, line height 1.15, at most 38 characters wide, balanced; body 16, office tables 15; small 15; labels 14; dock 12. Nothing smaller. Fields always 16. No serif, no small capitals except the one line over the public title.
Shadow: only what floats (sheet, menu) and the green card. Spacing: 4 px steps; page edge 20 on the phone.

## 3. One form per component

| Part                  | Form                                                                                                                                                                                                                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Button                | 50 px high, `main` 60 px. Filled blue: one per view, the sign-in button in the public bar aside. Quiet (soft blue): second, never on a soft blue panel; there the line button. Line: beside a field or a refusal. Danger: line in red, confirm by dialog. The verb names the result. Waiting: the button keeps its width and says so |
| Field                 | label above, 50 px, dark edge 3:1, error below with a word and a mark                                                                                                                                                                                                                                                                |
| Panel                 | white, hairline, 20 px. **Never a panel in a panel**: inside, rows with a line between                                                                                                                                                                                                                                               |
| Row                   | title, one line below, arrow; the whole row is the target                                                                                                                                                                                                                                                                            |
| Status                | pill with mark and word, five tones: your turn, waiting, attention, done, failed                                                                                                                                                                                                                                                     |
| Coloured card         | one per page, only for a valid membership or contract. Not running: white or amber. On a public page a sample, marked "Shembull"                                                                                                                                                                                                     |
| Table                 | from 900 px; first column opens the record and is underlined. On the phone rows with **the same facts and the same action**; nothing is left out                                                                                                                                                                                     |
| Filters               | search, then at most three selects; on the phone one button "Filters" that says what is on                                                                                                                                                                                                                                           |
| History               | dated events, newest first. No stage bar, no promised path                                                                                                                                                                                                                                                                           |
| Notice                | amber: know this first. Red: this failed, what is kept, one action. Beside the action it concerns, once                                                                                                                                                                                                                              |
| Empty, error, waiting | one state block: mark, what is so, what can be done, one action. Waiting: named status text, then grey lines in the shape of the content                                                                                                                                                                                             |

## 4. Frame

One bar, one menu model. **Computer** (from 900 px): logo, audience name, up to five entries, "Më shumë", then search (office), bell, account. No side navigation. **Phone**: dock with four entries and "Më shumë", which opens sheet M1. Current entry: blue on soft blue with a 3 px blue line, plus `aria-current`; "Më shumë" is marked when its page is open, and more than five entries in it are grouped. The open sheet is a dialog: focus stays inside, "Mbyll" belongs to it, focus returns on closing. The bar stays one line, with a short name ("Admin"). Language: public bar, sheet, account menu.
**A person never leaves their role**: each audience has its own record page in the same frame; the way back leads to the list the person came from, with its search, filters and position. A record always shows the case that was chosen, with the same person, turn and task as in the list.
Page head: way back with the name of the page above, title, status, one sentence, one action. No box around it.

## 5. Two densities

|                                                                                                                                 | calm (public, member)                          | work (staff, agent, admin)               |
| ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------- |
| Rows, at least                                                                                                                  | 68 px                                          | 56 px with one line, 68 px with two      |
| Text                                                                                                                            | 16                                             | tables 15 on a computer, 16 on the phone |
| Start                                                                                                                           | one task in display type                       | list or task list first                  |
| Same                                                                                                                            | tokens, parts, frame, targets of 44 px, states |                                          |
| Ground: white for start pages with the soft blue side column; soft blue ground with white panels for all other signed-in pages. |

## 6. Words

Short, polite plural (_ju_, _Вие_), verb first. One word per thing: **rast / случај**, **anëtarësi / членство**, **radha juaj / Ваш ред**. Sentence case. No internal ids, abbreviations or English. Say what is not yet true ("Ende i pakonfirmuar"). Never blame, never promise a result. **Public pages must convince as well as inform**: lead with what the person gains, in concrete words, then the proof, then one action. Within the truth rule: only services that exist, no result, amount, number, rating, partner or deadline that is not confirmed. WhatsApp and Viber stand side by side, only with confirmed accounts, also on the narrowest phone; a shared number stands once. Opening them is not receipt.

## 7. Page patterns

| Pattern           | Contents                                                                               | In R5.4                |
| ----------------- | -------------------------------------------------------------------------------------- | ---------------------- |
| Home              | whose turn, one task, side column with the rest                                        | member, agent, company |
| List              | head, search and filters, groups, table or rows, pages                                 | staff cases, people    |
| Record            | head with status; left the task, content, history; right the facts                     | case, handoff          |
| Step              | one question, answers, progress, what is sent and saved                                | first question         |
| Conversation      | the open task first, latest messages, composer always in view                          | messages               |
| Form and settings | sections in one column, save per section                                               | sign-in                |
| State             | empty, error, waiting inside the frame                                                 | three screens          |
| Public entry      | first screen: title, choices, help. Then any of the four public sections below, footer | home, public parts     |

**Public sections, fixed form, each at most once.** _Benefits_: heading, one sentence, three or four items of mark, short title and one line, no boxes. _Membership_: soft blue panel, left the heading, up to four ticked facts and one button, right the green sample card. _Trust_: heading and two to four checkable facts between hairlines (who we are, what we do not do, how data is handled). _Closing action_: dark blue panel, one sentence, one mint button, one contact link. Order: benefits, how it works, membership, trust, questions, closing.

## 8. New screens and new audiences

**Prototype first, every time.** 1. Choose the pattern. 2. Build the screen in the prototype from existing parts, Albanian and Macedonian, 390 and 1440, with its empty, error and waiting state. 3. Astra. 4. The owner sees the pictures. 5. Code. 6. F14 on the built page.
**A new audience** (company portal, C2B) is configuration. It may set: name beside the logo, menu entries, density, which home tasks and side entries appear, and its words. Rights and data visibility are not design: they need their own decision. **Never per page or audience**: colours, type, corners, buttons, fields, status tones, navigation model, state blocks. If a part is missing, it is added here first as a version.

## 9. Changes

The standard changes only as a numbered version, for one of three reasons: a new official standard, a real new business need, a usability fault that was shown. Each with Astra and the owner's yes; never for one page, never while a page is being built. A fix that restores the standard is not a change.

| Version | Date             | What                      |
| ------- | ---------------- | ------------------------- |
| 1.0     | 23 December 2026 | first standard, from R5.4 |
