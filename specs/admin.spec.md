## Handoff Spec: Admin area (`pages/admin/admin-orders.html`, `admin-products.html`, `admin-emails.html`, `admin-workshop-emails.html`)

### Overview
For the shop owner only. Password protected; not linked from the site menu. Open `http://localhost:3000/pages/admin-orders.html`; the browser asks for a login (user `admin`, password = `ADMIN_PASSWORD` in `.env`). Without `ADMIN_PASSWORD` the area stays locked (503). Source: `server/routes/admin.js`, `js/admin-*.js`, `css/admin/admin.css`.

### Layout
All four admin pages use the full width of the page (not limited to the normal content width), also the e-mail rows and the product rows. Page title, then tabs for the seven pages (Porudžbine, Radionice, Proizvodi, Analiza podataka, E-mailovi porudžbina, E-mailovi radionica, E-mailovi upita) in a column on the left (sticky, 14rem wide; the current tab has a pink edge and a lighter background) and the page content in the column beside them. Below 800px the tabs form a row above the content that scrolls sideways if needed. The tabs are drawn by `js/admin/admin-common.js`, which also moves the page content into the right-hand column. Lists and cards use the menu font (`--font-menu`) at normal size for readability.

### Button hints
On the Porudžbine, Radionice and Proizvodi pages, a button the mouse rests on for 3 seconds shows a small help box (pink border, `--color-surface`) under it, saying what the click will do (texts in `HINTS` in `js/admin/admin-hints.js`). It disappears when the mouse leaves, on click, key press or scroll, and never blocks the button. Not shown on touch screens (no hovering).

### Page: Porudžbine
- Kanban board across the whole page (the content is not limited to the normal page width). Four lanes, left to right: Poručeno, Spremno, Dostavljeno, Otkazano, each with its number of orders and its own tint (amber, green, blue, rose). Cards are see-through tints of their status color (amber, green, blue, red) with a thin matching border and light text, so a card changes color when it moves to another lane. Desktop (1100px and wider): 4 lanes side by side, each scrolling on its own; tablet: 2 per row; phone: one under the other.
- Above the board, three filters (the lanes and their counts show only matching orders, and a line says "Prikazano X od Y porudžbina."): **Pretraga** (text; finds order number, buyer name, e-mail, phone, address and the names of the items; capitals and accents are ignored, so "cvece" finds "Cveće") and **Sadrži** (a list of every product and workshop found in the orders, in two groups; shows only orders that contain the chosen one). **Plaćanje** (the same tags the cards show: Čeka plaćanje, Kartica odbijena, Plaćeno, Nije plaćeno (otkazano), Uplata vraćena, Bez online plaćanja). The filters can be used together; the choice stays when the board refreshes.
- One card per order, newest first inside its lane: number, product (old orders also colors and base), buyer (clickable e-mail and phone), pickup/delivery with address, wanted date, time placed (Serbian time). Order lines can be products or workshop places ("Radionica: ..."); an order with only workshop places says "Samo radionica (bez preuzimanja)" and has no wanted date. Each card also shows its **Status** (Poručeno, Spremno, Dostavljeno, Otkazano) and its **Plaćanje** as a small colored tag: Čeka plaćanje (amber), Kartica odbijena (red), Plaćeno (green, with the time paid), Nije plaćeno (otkazano) (red), Uplata vraćena (blue), or Bez online plaćanja (old orders).
- An order that is not paid yet (Čeka plaćanje / Kartica odbijena) cannot be marked as spremna (no button, the server refuses). It cancels itself when the buyer does not pay within 5 minutes (`PAYMENT_TIMEOUT_MINUTES`); the stock is given back. Cancelling a paid order sets its payment to "Uplata vraćena".
- Change a status by dragging the card to another lane (the lane gets a pink outline when the move is allowed) or with the buttons on the card (the only way on touch screens): Poručeno -> "Označi kao spremnu", "Otkaži"; Spremno -> "Označi kao dostavljenu", "Vrati u poručene", "Otkaži"; Dostavljeno and Otkazano have none and cannot be dragged (final).
- In a card, every open workshop line has a button **"Ukloni mesto"** (asks for confirmation); a removed one is crossed out with "(otkazano)". It does the same as removing the person on the workshop board (`DELETE /api/admin/orders/<id>/workshops/<workshop id>`): only that place is refunded, the person is e-mailed, the order stays open if it holds other lines, and is cancelled if it was the last one. Cancelling such an order later refunds only the rest (the e-mail says the amount, and is not sent when nothing is left to refund).
- "Otkaži" asks for confirmation, gives the products back to the stock and frees the workshop places. An order with only workshop places is finished (Dostavljeno) as soon as it is paid, and its card has one button, "Otkaži (vrati uplatu)", which cancels it and refunds the payment.
- Every status change except Spremno -> Poručeno e-mails the buyer (see below). Moving back is treated as a correction and the buyer is not told. The result message pops up big and colored at the top of the screen (green = done, red = could not be done, yellow = warning; it disappears after 10 s on every admin page) and says whether the e-mail was sent ("Kupcu je poslat e-mail."), only recorded in probni režim, or not sent.

### Page: Radionice
- Kanban board with the same look as the orders board, full width. Three lanes: **Aktivna** (green; free places left), **Popunjena** (amber; all places taken) and **Završena** (blue; you marked it as finished). One card per workshop (from `WORKSHOPS` in `server/routes/workshops.js`).
- Card: workshop title, ID, "Popunjeno: taken/places" and "Pokušaji kad nije bilo mesta" (people who tried to apply while it was full).
- Every card, in any lane, has a button **"Pogledaj prijavljene osobe (N)"**. It unfolds a list inside the card (and the button becomes "Sakrij prijavljene osobe"): for each person the name, e-mail and phone (clickable), the order number, and a tag "Čeka plaćanje" if the place is held but not yet paid. It lists the current round: paid places and places held by an order that is being paid; cancelled or expired ones are not shown. The list stays unfolded when the board refreshes. Data comes with `GET /api/admin/workshops` (`signups`).
- A workshop moves to **Popunjena** by itself when the last place is taken, and back to **Aktivna** if it is not full any more. You never move a card into Popunjena yourself.
- Every card shows **Datum radionice** (of the current round, or "nije postavljen") with a date field and "Sačuvaj datum" (`PUT /api/admin/workshops/<id>/rounds/<round>/date`; empty clears it). The date is shown on the public workshop pages. Reopening a workshop ("Vrati u aktivne") starts a new round without a date, so write the date of the new one. Earlier rounds and their people are in "Analiza podataka".
- Button "Označi kao završenu" (or drag the card to Završena) on Aktivna and Popunjena cards: the workshop takes no more signups and its public page says it is not available. Button "Vrati u aktivne" (or drag to Aktivna) on a Završena card: the workshop starts again from the beginning, with 0 places taken (a new "round").
- Status is saved in `workshop_state` (finished flag and round); the lane Aktivna/Popunjena is worked out from the signups of the current round. Signups of earlier rounds stay in the database and the e-mail log, but no longer count (not for places, not for the "already applied" check, not for the "Pokušaji" number).

### Page: Proizvodi
- Button "Dodaj proizvod" adds a hidden product named "Novi proizvod" with quantity 0; fill it in and save.
- A list with one line per product: small photo, name, price, "Količina: N" and a tag "Sakriven" when it is not shown on the site. Click a line to unfold it (it unfolds in place; the other lines stay as they are). The line shows what is saved on the server and is updated after "Sačuvaj" or a photo change. Unfolded: photo with "Dodaj / Promeni sliku" and "Ukloni sliku", fields Naziv, Opis, Cena (€), Količina, checkbox "Prikazan na sajtu", buttons "Sačuvaj" and "Obriši" (asks for confirmation; old orders keep the product name).
- Text fields are saved with "Sačuvaj"; a photo is saved as soon as it is picked. Only the changed part of the page is redrawn, so unsaved typing in any row is never lost. The browser shrinks it to a JPEG (longest side 1200px) first, the server keeps it in `images/products/`.
- Buyers see a product only if it is shown on the site. With quantity 0 it is greyed out with a "Rasprodato" tag (also on the admin line). Each order subtracts 1 from the quantity; cancelling an order gives it back.

### Pages: E-mailovi porudžbina, E-mailovi radionica and E-mailovi upita
- Three pages with the same look and the same code (`js/admin/admin-emails.js`, chosen by `<body data-email-scope>`). "E-mailovi porudžbina" shows the e-mails about orders, "E-mailovi radionica" the e-mails about workshop signups, "E-mailovi upita" the messages sent from the contact form (kind "Nova poruka sa kontakt strane (vama)"; the sender's name, e-mail and message are in the text; this page has no order, workshop or type filter, only period, result and e-mail address).
- Log of every e-mail the server sent or tried to send (owner and buyers / participants), newest first. Each row: time, kind, order number (orders) or workshop id (workshops), recipient, result tag. Click a row to see the subject, the full text and any error.
- Result tags: "Poslat", "Nije poslat (probni režim)", "Nije poslat (greška)".
- Filters: period (30 days, 90 days or all), result, type of e-mail (e.g. "Pokušaj prijave, nema mesta (vama)": the number of such e-mails is the number of people who tried when the workshop was full), e-mail address (text box; finds e-mails sent to that address and e-mails to you that mention it, e.g. the buyer's address; part of an address is enough), and either the order number (orders page) or the workshop (workshops page; lists the workshops found in the loaded e-mails). Nothing is deleted automatically: e-mails stay in the log.
- Under the filters a line "Prikazano e-mailova: N" counts the e-mails that match all filters.
- The workshop id is stored with each workshop e-mail (`emails.workshop_id`); see the workshop e-mails in `specs/workshops.spec.md`.

### E-mails (server/lib/email.js)
| When | To | Subject |
|------|----|---------|
| Order paid | Owner (`ORDER_NOTIFY_EMAIL`) | Nova porudžbina: <product> |
| Order paid | Buyer | Primili smo vašu porudžbinu |
| Status Spremno | Buyer | Vaša porudžbina je spremna |
| Status Dostavljeno | Buyer | Vaša porudžbina je završena (asks for impressions by reply) |
| Status Otkazano | Buyer | Vaša porudžbina je otkazana (also when not paid in time; says if the payment is refunded) |

Buyer e-mails are really sent only when `BUYER_EMAIL_FROM` is set (needs a verified Resend domain); otherwise they only appear in the log as "probni režim".

### States and Edge Cases
- A failed e-mail never blocks an order or a status change; it is logged and the admin message warns about it.
- Not allowed: going back from Dostavljeno, changing a completed or cancelled order (the server refuses); the only exception is cancelling a completed order that has only workshop places. Spremno -> Poručeno is allowed.
- Everything buyers typed is escaped before it is shown.
- The login needs HTTPS when the site is online.
- Responsive: cards and rows wrap on narrow screens; buttons are at least 44px high.
