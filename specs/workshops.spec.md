## Handoff Spec: Workshops (`pages/workshops.html`)

### Overview
Lists upcoming workshops. Currently one: "Napravi svoju novogodišnju ikebanu!". Its "Saznaj više" button opens the workshop page, where the place is added to the cart.

### Layout
Big faded page title "Radionice", then a `.grid` with one `.card.product-card`: title, "Broj mesta: 6", "Lokacija: Zrenjanin", "Kotizacija: 25€" (bold), "Saznaj više" button at the bottom center. Spacing between the detail lines is tightened with a small `<style>` block on the page.

### Design Tokens Used
`--color-surface`, `--color-text-muted`, `--space-xs`, `--space-md`.

### Components
| Component | Notes |
|-----------|-------|
| Workshop card | Title, fee and places (loaded from `GET /api/workshops/<id>` by `js/workshops.js`), location, link to `workshop-signup.html` |

### Responsive Behavior
Grid reflows to 1 column on narrow screens.

### Edge Cases
- Cards on the products, services and workshops pages are the same size: `.product-card` has `min-height: 22rem` and `.grid` rows are equally tall (`grid-auto-rows: 1fr`), both in `css/base.css`. A card with much more text than now would grow taller.
- The number of places (6) is written by hand here and in `WORKSHOPS` in `server/workshops.js`; keep them equal. The signup page takes the number from the server.

---

## Handoff Spec: Workshop page (`pages/workshop-signup.html`)

### Overview
Description of the workshop and a "Dodaj u korpu" button. A place is bought through the cart like a product (one place per purchase): it is held while the order is being paid and confirmed by the payment. The workshop id (`novogodisnja-ikebana`) is the `data-workshop` of the button row; the title, fee and number of places are only in `WORKSHOPS` in `server/workshops.js` (the page loads them from `GET /api/workshops/<id>` on load). Source: `js/workshop-signup.js`.

### Layout
Page title (cursive, normal size) = workshop name. Large bold line (`.text-highlight`) "Lokacija: Zrenjanin · Kotizacija: 25€" (fee from the server), a highlighted line (`.note-highlight`) "Popunjeno: 2/6" (places taken or held / total; when full it reads "Popunjeno: 6/6. Sva mesta su popunjena." and turns solid pink with dark text, `.note-highlight-strong`), a muted note "Moguće je kupiti samo jedno mesto po osobi (po porudžbini).", three description paragraphs ("Sav materijal je obezbeđen." is the last), then the buttons. The workshop card on `workshops.html` has the line "Jedno mesto po osobi".

### Components
| Component | Notes |
|-----------|-------|
| "Nazad na radionice" | Link to `workshops.html` |
| "Dodaj u korpu" | Puts one place in the cart; disabled when the workshop is full or finished (or the server cannot be reached) |
| Status line | `role="status"`; shows the big pop-up message (`showMessage`) |

### States and Interactions
| Element | State | Behavior |
|---------|-------|----------|
| "Dodaj u korpu" | Free place | Green pop-up "Dodato u korpu." |
| "Dodaj u korpu" | Already in the cart | Yellow pop-up "Radionica je već u korpi." |
| Page | Workshop full | The highlighted line is solid pink, the button is off |
| Page | Workshop marked Završena in the admin | The highlighted line reads "Radionica trenutno nije dostupna. Obavestićemo Vas o sledećem datumu radionice!" (solid pink), the button is off |

The buyer then goes to the cart (`specs/cart.spec.md`): name, e-mail and phone are asked there (same checks as before), and the order is paid on the payment page.

### How a place is taken (server)
1. **Order sent:** inside the order's transaction the place is *held* (`workshop_signups.status = 'reserved'`, linked to the order). It counts as taken, so two buyers can never get the last place. Refused with a red message when the workshop is full, finished, or the same name already has a place ("Već ste prijavljeni na radionicu ...").
2. **Paid:** the place becomes `accepted` and the e-mails below are sent. An order with only workshop places is finished by itself (status Dostavljeno, nothing to prepare).
3. **Not paid in 5 minutes, or cancelled in the admin (a paid order is refunded):** the place becomes `cancelled` and is free again.

### E-mails (server/workshop-email.js)
Sent after payment, one pair per paid place. Every e-mail is written to the e-mail log with the workshop id (page "E-mailovi radionica"). The order e-mail for the purchase itself is in the order e-mails page.
| When | To | Subject |
|------|----|---------|
| Place paid | Owner (`ORDER_NOTIFY_EMAIL`) | Nova prijava na radionicu: <title> (with places taken, e.g. 3 / 6) |
| Place paid | Participant | Primili smo vašu prijavu za radionicu |
Participant e-mails are really sent only when `BUYER_EMAIL_FROM` is set; otherwise they are only logged as "probni režim". The "full" e-mails (`owner_workshop_full`, `workshop_full`) are no longer sent; old ones stay in the log.

### Edge Cases
- Places are counted per round: when you reopen a finished workshop in the admin (Završena -> Aktivna) a new round starts, places are 0/N again and people who bought before can buy again.
- One person can only take one place (in the current round): the same first and last name (capitals, extra spaces and accents ignored, so "Ana Petrović" = " ana petrovic ") is refused; only the name is compared.
- The old free signup form and `POST /api/workshops/<id>/signups` are gone. Old signups stay in `workshop_signups`; the admin counter "Pokušaji kad nije bilo mesta" only shows the old ones (nobody can try any more while it is full, the button is off).
