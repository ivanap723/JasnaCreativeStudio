## Handoff Spec: Workshops (`pages/site/workshops.html`)

### Overview
Lists upcoming workshops. Currently one: "Napravi svoju novogodišnju ikebanu!". Its "Saznaj više" button opens the workshop page, where the place is added to the cart.

### Layout
Big faded page title "Radionice", then a `.grid` with one `.card.product-card`: title, then the four details in two columns (left: "Broj mesta: 6" and "Datum", right: "Lokacija: Zrenjanin" and "Kotizacija: 25€" in bold with the price in a transparent green pill; one column below 480px), "Saznaj više" button at the bottom center; when the workshop is full or finished, the text link "Obavesti me kada bude dostupno" under it. Spacing between the detail lines is tightened with a small `<style>` block on the page.

### Design Tokens Used
`--color-surface`, `--color-text-muted`, `--space-xs`, `--space-md`.

### Components
| Component | Notes |
|-----------|-------|
| Workshop card | Title, fee and places (loaded from `GET /api/workshops/<id>` by `js/site/workshops.js`), location, link to `site/workshop-signup.html` |

### Responsive Behavior
Grid reflows to 1 column on narrow screens.

### Edge Cases
- Cards on the products, services and workshops pages are the same size: `.product-card` has `min-height: 22rem` and `.grid` rows are equally tall (`grid-auto-rows: 1fr`), both in `css/base/base.css`. A card with much more text than now would grow taller.
- The number of places (6) is written by hand here and in `WORKSHOPS` in `server/routes/workshops.js`; keep them equal. The signup page takes the number from the server.

---

## Handoff Spec: Workshop page (`pages/site/workshop-signup.html`)

### Overview
Description of the workshop and a "Dodaj u korpu" button. A place is bought through the cart like a product (one place per purchase): it is held while the order is being paid and confirmed by the payment. The workshop id (`novogodisnja-ikebana`) is the `data-workshop` of the back link (`nav.back-links`); the title, fee and number of places are only in `WORKSHOPS` in `server/routes/workshops.js` (the page loads them from `GET /api/workshops/<id>` on load). Source: `js/site/workshop-signup.js`.

### Layout
Two columns (stacked below 900px, photos first): the information on the left, on the right the photos of `images/gallery/new-year` in two columns side by side (`js/shared/photo-columns.js`, `css/site/workshop-page.css`): like the gallery carousels the pictures glide slowly by themselves (30px/s), loop forever, fade out at the top and bottom and glow on hover; the left column moves up, the right one down; a click enlarges a picture (`js/shared/photo-viewer.js`). With reduced motion they do not move. Page title (cursive, normal size) = workshop name. Three short highlights (`.note-highlight`) side by side in one row (wrapping on narrow screens): "Lokacija: Zrenjanin", "Kotizacija: 25€" (fee from the server), "Datum: ..."; then a highlighted line (`.note-highlight`) "Popunjeno: 2/6" (places taken or held / total; when full it reads "Popunjeno: 6/6. Sva mesta su popunjena." and turns solid pink with dark text, `.note-highlight-strong`), a muted note "Moguće je kupiti samo jedno mesto po osobi (po porudžbini).", three description paragraphs ("Sav materijal je obezbeđen." is the last), then the buttons. The workshop card on `site/workshops.html` has the line "Jedno mesto po osobi".

### Components
| Component | Notes |
|-----------|-------|
| "Nazad na radionice" (back link, upper left) | Link to `site/workshops.html` |
| "Dodaj u korpu" | Puts one place in the cart; disabled when the workshop is full or finished (or the server cannot be reached) |
| Status line | `role="status"`; shows the big pop-up message (`showMessage`) |

### States and Interactions
| Element | State | Behavior |
|---------|-------|----------|
| "Dodaj u korpu" | Free place | Green pop-up "Dodato u korpu." |
| "Dodaj u korpu" | Already in the cart | Yellow pop-up "Radionica je već u korpi." |
| Page | Workshop full | The highlighted line is solid pink, the form is hidden and the text link "Obavesti me kada bude dostupno" (pop-up with e-mail and "Potvrdi", same as on sold-out products) appears below the buttons; the visitor is e-mailed when the workshop is active again (a place freed or you reopened it) |
| Page | Workshop marked Završena in the admin | The highlighted line reads "Radionica trenutno nije dostupna." (solid pink), the sign-up form is hidden and "Obavesti me kada bude dostupno" is right under it |

The buyer then goes to the cart (`specs/cart.spec.md`): name, e-mail and phone are asked there (same checks as before), and the order is paid on the payment page.

### How a place is taken (server)
1. **Order sent:** inside the order's transaction the place is *held* (`workshop_signups.status = 'reserved'`, linked to the order). It counts as taken, so two buyers can never get the last place. Refused with a red message when the workshop is full, finished, or the same name already has a place ("Već ste prijavljeni na radionicu ...").
2. **Paid:** the place becomes `accepted` and the e-mails below are sent. An order with only workshop places is finished by itself (status Dostavljeno, nothing to prepare).
3. **Not paid in 5 minutes, or cancelled in the admin (a paid order is refunded):** the place becomes `cancelled` and is free again.

### E-mails (server/lib/workshop-email.js)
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
