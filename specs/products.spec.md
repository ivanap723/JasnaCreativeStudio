## Handoff Spec: Products (`pages/shop/products.html`)

### Overview
Product listing. Also the target of the menu search: `shop/products.html?q=term` filters the list. Each product has a "Dodaj u korpu" button that puts one piece in the cart (see `cart.spec.md`). The products are edited on the admin page "Proizvodi".

### Layout
`.grid` of product cards (min 220px). Each card: photo (if any; shown whole, 16rem tall; click it to see it enlarged, click again or Escape to close), name, "Opis: ...", "Cena: €..." (a transparent green pill), "Dostupno: N" (pieces left), "Dodaj u korpu" button at the bottom center (a sold out card is greyed out with a "Rasprodato" tag in its corner; the card itself is not greyed out as a whole (only its texts and photo): instead of "Dodaj u korpu" it has a full-strength text link "Obavesti me kada bude dostupno" (underlined, pink, not a button), which opens a small pop-up above it with an e-mail field and "Potvrdi" (closes on a click elsewhere or Escape) and stores the request; the visitor is e-mailed when the product is back).

### Design Tokens Used
`--color-surface`, `--color-accent`, `--color-text-muted`, `--space-md`.

### Components
| Component | Props | Notes |
|-----------|-------|-------|
| Product card | `id`, `name`, `price`, `dimensions`, `description`, `image`, `available` | Data in the database (table `products`), loaded from `GET /api/products` (visible products only) |
| Dodaj u korpu button | `id` | Adds one piece to the cart (browser localStorage) and shows "Dodato u korpu." Not shown when the product is sold out |
| Empty state | none | "Nijedan proizvod ne odgovara vašoj pretrazi." |

### States and Interactions
| Element | State | Behavior |
|---------|-------|----------|
| Search | `?q=ven` | Case-insensitive match on name, dimensions and description |
| Page | Open | The list is asked for again every 10 seconds (and when the tab becomes visible again), so "Dostupno" follows every processed order; the page is redrawn only when something changed |
| Search | No match | Empty state shown, grid empty |
| Dodaj u korpu | Click | One more piece of the product in the cart; the "Korpa" menu counter goes up |

### Responsive Behavior
Grid reflows from 4 columns to 1 as width shrinks.

### Edge Cases
- Cards on the products, services and workshops pages are the same size: `.product-card` has `min-height: 22rem` and `.grid` rows are equally tall (`grid-auto-rows: 1fr`), both in `css/base/base.css`. A card with much more text than now would grow taller.
- **Long names**: wrap, no truncation.
- **Price format**: euro, whole numbers. Prices live only here; they are not saved with orders.
- **Adding a product**: add it only to `server/routes/products.js` (set `orderPage` and `needsBase`); the page and the order check both read that list.
- **Security**: escape text before inserting it into HTML if data ever comes from a backend.

### Accessibility Notes
Product list is a `<ul>`; each name is an `<h3>`.
