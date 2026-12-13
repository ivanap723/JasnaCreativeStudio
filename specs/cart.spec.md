## Handoff Spec: Cart (`pages/shop/cart.html`)

### Overview
Buyers add products with "Dodaj u korpu" on the products page and workshop places with "Dodaj u korpu" on a workshop page (one place per workshop), then open "Korpa" in the menu (it shows a small pink counter with the number of pieces), check the cart, give their details and send ONE order for everything. The cart is kept in the browser (localStorage key `jasna-cart`, `[{ id, quantity }]` for products and `{ workshop, quantity: 1 }` for a workshop place), so it survives page changes and reloads but is not shared between devices. Source: `js/shop/cart.js`, `js/shop/cart-page.js`, `js/shop/order-details.js`, `css/shop/cart.css`.

### Layout
Big page title "Korpa". Then:
1. **Cart rows** (`.cart-line`): products: photo (if any; click to enlarge), name and unit price, amount with − / + buttons, line sum (green pill), "Ukloni". Workshop places: title, "Radionica · €25 · slobodnih mesta: N · samo jedno mesto po osobi", and "Datum: dd.mm.yyyy." (or "biće naknadno objavljen"), line sum, "Ukloni" (no amount: one place only).
2. **Ukupno**: the total, right aligned.
3. **Buyer details**, **pickup / delivery**, **date**: added by `js/shop/order-details.js`: Ime i prezime, Email, Telefon (required, also the participant's details for a workshop); "Lično preuzimanje" / "Dostava" (address, with the "Pronađi adresu" button, only for delivery); date at least 48 h ahead. Pickup / delivery and the date are for the products only: they are hidden (and not required) when the cart holds only workshop places.
4. `.button-row`: "Nazad na proizvode" and "Idi na plaćanje", then the status message.

### States and Interactions
| Element | State | Behavior |
|---------|-------|----------|
| Page | Cart empty | "Korpa je prazna." followed by the text links "Pogledajte sve proizvode" (`shop/products.html`) and "Pogledajte sve radionice" (`site/workshops.html`), and no form (the suggestions below stay) |
| Page | A product was deleted, hidden or sold out, or a workshop became full or finished, since it was added | Its row is removed with the yellow message "Neke stavke više nisu dostupne i uklonjene su iz korpe." |
| − / + | Click | Changes the amount (at most 20 per product and never more than the pieces left; − at 1 removes the row) |
| Submit | Order saved | The cart is emptied and the buyer goes to the payment page (`shop/pay-test.html`, see `specs/pay-test.spec.md`) |
| Submit | Refused (e.g. not enough left) | Red message with the server's text, the cart is refreshed |

### Server checks (`validateOrder` in `server/server.js`)
1 to 20 different lines (products and workshop places), each with an amount of 1 to 20, every product visible and with enough pieces left; name, valid e-mail, phone; for orders with products: pickup or delivery, address for delivery, date at least 48 h ahead (an order with only workshop places is saved with delivery `radionica` and no date). A workshop place is held in the same transaction (see `specs/workshops.spec.md`) and the order is refused when it is full, finished or the same name already has a place. All amounts are subtracted from the stock in one transaction. Name and price of each product are copied into `order_items`, so later edits do not change the order; the order's `product` text is a short summary like "2 × Venčić S, Ikebana M". The admin board shows the items and the total; the owner e-mail lists them too; cancelling gives all amounts back.

### Responsive Behavior
Rows wrap on narrow screens (photo, name, amount, sum and "Ukloni" go onto several lines). Form fields max 750px wide.

### Accessibility Notes
The amount has an `aria-live` region; the − and + buttons have labels ("Manje", "Više").

### Suggestions ("Možda vas zanima")
Under the form (also when the cart is empty; hidden while an order waits for its payment): up to 3 of the newest available products that are not in the cart (photo, name, price right above the button, "Dodaj u korpu") and the workshops that are open and not in the cart (photo, title, fee, "Saznaj više" to the workshop page). The list follows the cart: what is added disappears from it.
