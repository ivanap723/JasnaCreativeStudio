# Jasna Flower Studio

Portfolio and online store for a flower studio: a plain HTML/CSS/JS front end plus a small Node + SQLite back end for products, orders, admin and e-mails. No build step.
Run `npm start` and open http://localhost:3000 to view it (it forwards to `pages/index.html`).

## Goals
- Readable, simple, easy-to-maintain code: the owner plans to extend it (cart, payment, more pages).
- Dark green background on every page, cursive headings, elegant serif body text.
- Responsive: phones, tablets, desktop.
- The site is in Serbian (Latin script). Use Serbian for everything visitors and the admin see.

## Architecture: what is shared, what is a module
The project is built to be a BLUEPRINT for similar shops. It is modular by folder and by file, not by a plug-in loader: a "module" is a set of files that belong together, and taking it out means deleting those files and removing its few registration lines (below). Nothing is switched on by a flag except online payment (`ONLINE_PAYMENT`).

### Shared core (every site keeps this)
- Identity: `js/shared/site-config.js` (name, owner, address, e-mail, Instagram, storage prefix), `css/base/tokens.css` (colours, fonts, spacing), `images/logo.png`, e-mail colours in `server/lib/config.js`.
- Page shell: `js/shared/layout.js` (title, menu, `MENU_ITEMS`), `site-search.js` (`PAGES`), `message.js`, `glitter.js`, `validation.js`, `photo-viewer.js`, `css/base/*`.
- Server: `server/server.js` (Express app, static folders), `lib/config.js` (all settings), `lib/db.js` (tables), `lib/validation.js`, `lib/email.js` (Resend + e-mail log).
- Admin shell: the login and `/api/admin/*` router (`server/routes/admin.js`), `js/admin/admin-common.js` (tabs in `renderAdminNav`, `adminRequest`, `photoToJpeg`), `css/admin/admin.css`.

### Modules (feature = files that go together)
| Module | Pages | Front-end files | Server files | Tables | Needs |
|---|---|---|---|---|---|
| Gallery | `site/gallery.html`, `admin/admin-gallery.html` | `js/site/gallery.js`, `js/admin/admin-gallery.js`, `css/site/gallery.css` | `routes/gallery.js` (+ admin routes in `admin.js`) | `gallery_albums`, `gallery_photos` | core |
| Services | `site/services.html`, `site/service.html`, `admin/admin-services.html` | `js/site/services.js`, `service-page.js`, `js/admin/admin-services.js` | `routes/services.js` (+ admin routes) | `services`, `service_photos` | core |
| Contact | `site/contact.html`, `admin/admin-inquiry-emails.html` | `js/site/contact.js` | `routes/contact.js` | uses `emails` log | core, e-mail |
| Shop (products, cart, orders) | `shop/products.html`, `product.html`, `cart.html`, `search.html`, `admin/admin-orders.html`, `admin-products.html`, `admin-emails.html` | `js/shop/*` (except `pay-test.js`), `js/admin/admin-orders.js`, `admin-products.js`, `admin-emails.js`, `css/shop/*` | `routes/products.js`, order code in `server.js`, admin routes | `products`, `product_photos`, `orders`, `order_items`, `emails` | core |
| Online payment (switch) | `shop/pay-test.html` | `js/shop/pay-test.js`, `css/shop/pay-test.css` | `routes/payment.js` | columns of `orders` (`payment_status`, `payment_reference`, `paid_at`, `refunded_amount`) | Shop |
| Workshops | `site/workshops.html`, `workshop-signup.html`, `admin/admin-workshops.html`, `admin-workshop-emails.html` | `js/site/workshops.js`, `workshop-signup.js`, `card-carousel.js`, `js/admin/admin-workshops.js`, `css/site/workshop-page.css` | `routes/workshops.js`, `lib/workshop-email.js` (+ admin routes) | `custom_workshops`, `workshop_photos`, `workshop_signups`, `workshop_rounds`, `workshop_state` | Shop (a place is bought through the cart and an order) |
| "Obavesti me" (restock alerts) | in the products and workshop pages | `js/shop/notify-popup.js`, `css/shop/notify.css` | `lib/restock.js`, `lib/notify-limit.js`, notify routes in `products.js` / `workshops.js` | `product_interest`, `workshop_interest` | Shop, Workshops |
| Analysis | `admin/admin-analytics.html` | `js/admin/admin-analytics.js`, `admin-charts.js`, `xlsx-export.js`, `css/admin/admin-analytics.css` | `routes/analytics.js` | read-only (orders, signups, interest) | Shop, Workshops |

### Registration points: the only shared lines to edit when a module is added or removed
1. `MENU_ITEMS` in `js/shared/layout.js` (the menu).
2. `PAGES` in `js/shared/site-search.js` (the menu search).
3. The tab list in `renderAdminNav` in `js/admin/admin-common.js` (admin tabs).
4. `app.use(require("./routes/..."))` in `server/server.js` (public routes) and, for admin routes, `server/routes/admin.js` (one router for orders, workshops, products, services and gallery; not split per module yet).
5. The table definitions in `server/lib/db.js` (tables of a removed module can simply stay empty) and limits in `server/lib/config.js`.
6. The home page links, `specs/`, `README.md` and this file.
Every page must load `js/shared/site-config.js` before `layout.js`.

### Per-site settings (what to change for another studio)
`site-config.js`, `tokens.css`, e-mail colours and `ONLINE_PAYMENT` in `config.js`, `images/logo.png`, `images/arrangement.png`, the Serbian texts in the HTML pages, `.env`. Content (products, services, workshops, gallery photos) is entered on the admin pages, not in code. The gallery's first albums and the first workshop are starting data inside `routes/gallery.js` and `routes/workshops.js` (copied into the database once); replace or delete them for a new site.

### Dependencies that make removal harder
- Workshops cannot exist without Shop: a place is an `order_items` line and is paid with the cart.
- Analysis and "Obavesti me" read Shop and Workshops tables; remove those tabs and routes together with them.
- Payment is not a separate module in the database: `orders` always carries the payment columns. Turn it off with `ONLINE_PAYMENT: false` rather than deleting it.

## Structure
### Website
- Folders: files are grouped by who uses them. `base` / `shared` = every page; `shop` = products, cart, order, payment; `site` = home, gallery, services, contact, workshops; `admin` = the password-protected admin pages.
  - `css/`: `base/` (tokens, base, layout), `shop/`, `site/`, `admin/`. `js/`: `shared/`, `shop/`, `site/`, `admin/`. `server/`: `server.js` plus `routes/` (the API: products, workshops, contact, payment, admin, analytics) and `lib/` (db, config, email, workshop-email, validation, restock, notify-limit). `server/data.db` stays in `server/`.
  - A new file goes into the folder of the page it belongs to; code used by several pages goes to `shared/` (or `lib/` on the server).
- `pages/`: all HTML pages. `index.html` is at the top, the others are in `site/`, `shop/` and `admin/` (so `../../css/`, `../../js/` and `../../images/`; `index.html` uses `../css/` ...). Links between pages are written from the site root (`/pages/shop/cart.html`), so the depth never matters. The whole `/pages/admin` folder needs the admin login (`server/routes/admin.js`).
  - Public: `index.html`, `site/gallery.html`, `shop/products.html`, `site/services.html`, `site/workshops.html`, `site/contact.html`.
  - Detail pages: `shop/cart.html` (the cart and the order form), `shop/pay-test.html` (TEST payment page after an order), `site/service.html` (one service, `?usluga=<id>`), `site/workshop-signup.html`.
  - Admin (password protected): `admin-orders.html`, `admin-workshops.html` (workshop board), `admin-products.html` (add/edit products, stock and photos), `admin-services.html` (add/edit services and their pictures), `admin-gallery.html` (which photos each gallery album shows: add, remove, move; `js/admin/admin-gallery.js`), `admin-emails.html` (order e-mails), `admin-workshop-emails.html` (workshop e-mails), `admin-inquiry-emails.html` (messages from the contact form), `admin-analytics.html` (Analiza podataka: tabs Učesnici radionica, Prodaja (products and workshops, with charts), Kupci).
- `css/base/tokens.css`: design tokens (colors, fonts, sizes, spacing) and the Google Fonts import. Change look here first.
- `css/base/base.css`: shared styles (buttons, cards, grid, big page titles).
- `css/base/layout.css`: site title (shining) and menu bar.
- `css/admin/admin-analytics.css`: tables and charts of the analysis page.
- `css/site/home.css`, `css/site/gallery.css`, `css/shop/order.css`, `css/admin/admin.css`: page-specific styles.
- `js/shared/site-config.js`: the studio's identity in one place (`SITE`: name, owner's first name, address, e-mail, Instagram, localStorage key prefix). Loaded BEFORE `layout.js` on every page (a new page needs that script tag) and `require`d by `server/lib/config.js` (`STUDIO_NAME`). HTML `<title>` has only the page part ("Kontakt"), `layout.js` appends the name; `data-site="..."`, `data-site-href` and `data-site-instagram-embed` in the HTML are filled from `SITE`. Colours stay in `css/base/tokens.css` (+ e-mail colours in `config.js`), the logo is `images/logo.png`.
- `js/shared/layout.js`: renders the shared title, menu and search on every page (`MENU_ITEMS` lists the pages).
- `js/shared/site-search.js`: the menu search: `PAGES` (add a line to make a page searchable), word-start matching without accents ("ike" finds "ikebana"; words under 2 letters ignored), suggestions under the menu search box. `js/shop/search.js` lists the same matches on `shop/search.html` (load `site-search.js` after `layout.js` on every page).
- `js/shared/message.js`: `showMessage(text, kind)`, the big pop-up message at the top of the screen (green/red/yellow) used by every form and admin page; styles `.message` in `css/base/base.css`.
- `js/shared/glitter.js`: falling glitter that trails the mouse cursor on the pages visitors see (not on the admin pages).
- `js/site/gallery.js`: carousels (one per album from `GET /api/gallery`) plus the enlarged-photo lightbox.
- `js/shop/products.js`: loads the product list from `GET /api/products` and does the search filtering (`?q=term`).
- `pages/shop/product.html` + `js/shop/product-page.js` + `css/shop/product-page.css`: the page of one product (`?id=<id>`, opened from the product name on the products page; `GET /api/products/:id`): text centred on the left, one big picture with a row of small ones on the right, "Dodaj u korpu" or the notify link.
- `js/shop/order-rules.js`: `loadOrderRules()` (minimum preparation time from `/api/order-rules`).
- `js/shop/order-details.js`: adds buyer details, pickup/delivery and date (min. 48 h ahead) to an order form and sends the order (`sendOrder`).
- `js/shop/address-lookup.js`: "Pronađi adresu" button for the delivery address, searching Nominatim (free, OpenStreetMap, no key; one search per click because Nominatim forbids suggest-as-you-type; buyers may still type any address). The owner e-mail contains a Google Maps link built from the address text (`mapsLink` in `server/lib/email.js`).
- `js/shop/cart.js`: cart helpers (add, change amount); the cart is kept in the browser's localStorage (`CART_KEY` and the menu counter are in `js/shared/layout.js`).
- `js/shop/cart-page.js`: the cart page: shows the cart with current prices, changes amounts, sends the order.
- `js/shop/pay-test.js`: the test payment page: countdown, sends the test card to `/api/payments/<ref>/pay`, shows the result (`css/shop/pay-test.css`).
- `js/shared/photo-viewer.js`: click a product photo (`<img data-zoom>`) to see it enlarged.
- `js/site/contact.js`: sends the contact form (`POST /api/contact`).
- `js/shared/validation.js`: name, e-mail and phone checks shared by the order and contact forms (the server rules are in `server/lib/validation.js`).
- `js/site/services.js` (the cards on `site/services.html` from `GET /api/services`) and `js/site/service-page.js` (`site/service.html`: title, text, pictures; in the text a blank line = new paragraph, a line starting with `# ` = heading).
- `js/site/workshops.js`: fills the workshop cards on `site/workshops.html` (title, fee, places, date) from the server.
- `js/site/workshop-signup.js`: the workshop page: shows the workshop and puts a place in the cart ("Dodaj u korpu"); the workshop id is the button row's `data-workshop`.
- `js/admin/admin-analytics.js` (the three tabs, loaded when opened) and `js/admin/admin-charts.js` (bar, column and pie charts in plain HTML/CSS, no library). `js/admin/xlsx-export.js` writes an Excel file (`downloadXlsx`, no library); the button "Izvezi u Excel" exports the open tab: its tables as filtered and sorted on screen, plus the numbers behind the charts.
- `js/admin/admin-hints.js`: on the orders, workshops and products admin pages, a button hovered with the mouse for 3 s shows a help text about what it will do (`HINTS`; styled `.admin-hint` in `css/admin/admin.css`). A new admin button needs a line there.
- `js/admin/admin-common.js` (also `escapeHtml`, `formatUtcTime`), `js/admin/admin-orders.js`, `js/admin/admin-workshops.js`, `js/admin/admin-products.js`, `js/admin/admin-services.js`, `js/admin/admin-emails.js`: the admin pages (`admin-emails.js` serves the three e-mail pages, chosen by `<body data-email-scope>`).
- `images/gallery/<folder>/1.jpg ... N.jpg`: gallery photos. `images/arrangement.png`: home page picture (cutout, no background). `images/products/`: product photos (uploaded from the admin page; do not edit by hand).
- `specs/*.spec.md`: one design handoff spec per page, plus `shared-layout.spec.md` and `admin.spec.md`.

### Server (`server/`)
- `config.js`: all settings you may want to change (port, 48 h minimum, units per order, text length limits, contact-form limit, studio name, e-mail look). The order form reads `MIN_PREPARATION_HOURS` from `GET /api/order-rules`.
- `products.js`: `GET /api/products` (visible products from the database) and the helpers for editing them. `server.js`: Express app. Public API: `GET /api/products`, `GET /api/order-rules`, `POST /api/orders` (the cart: `items` = product ids and amounts; validates everything again on the server). Serves ONLY `pages/`, `css/`, `js/`, `images/` as the website; never serve the project folder (it holds the database and code). `/` forwards to `/pages/index.html`.
- `admin.js`: admin login (HTTP Basic, user `admin`, password `ADMIN_PASSWORD`) and `/api/admin/*`: orders list, order status changes, product editing (stock, photos), e-mail log.
- `email.js`: e-mails through Resend, plus the e-mail log (also used by the workshop e-mails). The wording of the buyer e-mails is in `statusMessage`.
- `restock.js`: "Obavesti me kada bude dostupno": `notifyRestocked()` e-mails the people in `product_interest` when a product is back in stock and the people in `workshop_interest` when a full or finished workshop is `active` again (called after an admin product save, a reopened workshop, a removed workshop place, a cancelled order and an expired order). `POST /api/products/:id/notify` (`products.js`) and `POST /api/workshops/:id/notify` (`workshops.js`) store a request (only for something sold out / full / finished); `notify-limit.js`: 10 per visitor per 10 min. Kinds `product_available` and `workshop_available` in the e-mail log. Front end: `js/shop/notify-popup.js` (`notifyBoxHtml`) + `css/shop/notify.css`, used by `shop/products.html` and `site/workshop-signup.html` (not the cards on `site/workshops.html`).
- `payment.js`: online payment with a FAKE test gateway (`createPayment`, `chargeCard`; replace these two for a real provider): `GET /api/payments/:ref`, `POST /api/payments/:ref/pay`, and the check that cancels orders not paid in time (`expireUnpaidOrders`, run every `PAYMENT_CHECK_SECONDS`).
- `analytics.js`: read-only numbers for the analysis page (`GET /api/admin/analytics/workshops|sales|buyers`); what counts as a sale, a cancelled and an unpaid order is written at its top. Mounted inside the admin router, so it needs the login.
- `gallery.js`: `GET /api/gallery` (albums with at least one photo) and the helpers for `/api/admin/gallery` in `admin.js`. Tables `gallery_albums` + `gallery_photos` (file = path inside `images/`); the five first albums are copied once from the old folders `images/gallery/<folder>/N.jpg` (committed, never deleted by the admin); uploaded photos are saved in `images/gallery-uploads/` (in `.gitignore`, back up with the database). Albums themselves are not editable yet, only their photos.
- `services.js`: `GET /api/services(/:id)` (visible services only) and the helpers for the admin routes in `admin.js` (`/api/admin/services`, pictures uploaded to `images/services/`, in `.gitignore` like the other uploads). A service is shown only when `visible` and it has at least one picture; the first service (decor consulting) is copied into the table once.
- `workshops.js`: `WORKSHOPS` (the workshops in memory: id, title, fee, places, location, description; the first one is only the starting data, copied once into the table `custom_workshops`, which is the real source; the others are added on the admin page), `GET /api/workshops(/:id)` and the place helpers used by orders and payment (`reservePlace`, `confirmPlaces`, `releasePlaces`). `workshop-email.js`: the owner and participant e-mails for signups (wording inside).
- `validation.js`: name, e-mail, phone and message checks, used by orders and the contact form.
- `contact.js`: `POST /api/contact` e-mails the visitor's message to `ORDER_NOTIFY_EMAIL` and logs it (admin page "E-mailovi upita"; at most 5 per visitor per 10 minutes).
- `db.js`: SQLite file `server/data.db` (not committed). Tables: `products` (name, price, `dimensions`, `description` (both text, "Dimenzije" and "Opis" on the site), `image` = file name of the first photo, `visible`, `quantity`; starts empty) with `product_photos` (all its pictures in order, up to `PRODUCT_MAX_PHOTOS`), `orders` (+ `order_items`: product or workshop name, price and amount copied at order time; `workshop_id` is set for a workshop place), `workshop_signups` (one row per place bought: `reserved` while the order is being paid, `accepted` when paid, `cancelled` when freed; old rows may be `full`), `workshop_rounds` (the date of each workshop round, set on the admin board; the earlier rounds with their paid people are the "Prethodni termini" record), `workshop_state` (which workshops you marked as finished, and the "round": reopening a workshop starts a new round and the places count from 0 again), `workshop_interest` (the same for workshops), `custom_workshops` (the workshops: title, fee, places, location, description) with `workshop_photos` (their pictures in order), `gallery_albums` (+ `gallery_photos`: the albums and the photos each one shows, in order) and `services` (+ `service_photos`: title, short `summary` for the card, `details` for the page, `visible`; pictures in order) and `product_interest` (who asked to be told when a sold-out product is back; `notified_at` set once told; the rows stay and feed "Najtraženiji" on the Prodaja tab), `emails` (log with `order_id` or `workshop_id`; nothing is deleted automatically). Uses Node's built-in `node:sqlite`.
- Settings are in `.env` (not committed): `RESEND_API_KEY`, `ORDER_NOTIFY_EMAIL` (where "new order" mails to the owner go), `ADMIN_PASSWORD`, and later `BUYER_EMAIL_FROM` (see below). Restart the server after changing server code or `.env`.

## How orders work
- ONLINE PAYMENT SWITCH: `ONLINE_PAYMENT` in `server/lib/config.js` (sent to the browser in `GET /api/order-rules` as `onlinePayment`). `false`: the order form has no card choice (a hidden `payment_method=cod` field and a note instead), and the server makes every order `cod` whatever the request says. `true` (now): the buyer chooses "Plati odmah karticom" or "Plati pouzećem".
- Pay in person / on delivery (`payment_method` `cod`, `payment_status` `cod`): no payment page; the order is `pending` at once, the owner and buyer e-mails go out immediately, held workshop places are confirmed at once, and an order with only workshop places is `completed` at once (the fee is paid at the workshop; "Ukloni mesto" handles no-shows). Cancelling gives the stock back with no refund. The rest of this section describes the card path (`ONLINE_PAYMENT` true), which is kept for later.
- A buyer fills an order form (the cart can hold products and workshop places; pickup / delivery and the 48 h date are only for products). The server checks input, stock, free workshop places and the 48 h minimum, saves the order as `pending` with payment `unpaid`, subtracts the amounts from the products' quantities, and sends the buyer to the payment page. After a successful (test) payment the order is `paid` and the server e-mails the owner and the buyer. Not paid within `PAYMENT_TIMEOUT_MINUTES` (5): the order is cancelled and the stock given back. Payment status (`orders.payment_status`): `unpaid`, `failed` (card declined, can retry), `paid`, `expired`, `refunded` (paid order cancelled), `none` (old orders). An unpaid order cannot be marked `ready`.
- Payment page protection: the secret `ref` in its address is the only key (no session), the page shows only order number, total and status, card data is never saved or logged, `<meta name="referrer" content="no-referrer">` keeps the link from leaking, `/api/payments` answers send `Cache-Control: no-store`, and after `PAYMENT_MAX_ATTEMPTS` (5) wrong or declined cards the payment is locked (in memory) until the order expires.
- Test cards on the payment page: `4242 4242 4242 4242` succeeds, `4000 0000 0000 0002` is declined.
- Statuses: `pending` (Poručeno) <-> `ready` (Spremno) -> `completed` (Dostavljeno); `pending`/`ready` -> `cancelled` (Otkazano, gives the stock back). Completed and cancelled are final. Each status change e-mails the buyer, except moving `ready` back to `pending` (a correction). The admin orders page is a kanban board (drag cards between lanes).
- A product is orderable only if `visible = 1` and `quantity >= 1`; an order may take at most `MAX_ITEM_QUANTITY` pieces of a product; with quantity 0 the products page says "Rasprodato". Several photos per product are uploaded on the admin page (shrunk to a JPEG in the browser) and saved in `images/products/`; the products page shows a slider when a product has more than one.
- Buyer e-mails need a verified domain in Resend. Until `BUYER_EMAIL_FROM` is set in `.env`, they are only recorded in the e-mail log with the result "mock" (not sent). Setting it makes the same code send real e-mails.
- Removing ONE workshop place (workshop board or "Ukloni mesto" on the order card, both through `cancelWorkshopPlace` in `server/routes/admin.js`): the signup and its `order_items` line (`cancelled = 1`) are cancelled, only that place's price is refunded and added to `orders.refunded_amount` (never more than the order total), the person gets the workshop e-mail; if no line is left the order is cancelled. Cancelling a whole order refunds `total - refunded_amount` only, and e-mails the buyer only when something is left to refund.
- The workshop date (of the signup's round, or "biće naknadno objavljen") is shown in the cart, the owner and buyer order e-mails and the participant e-mail (`workshopDateText` in `server/lib/email.js`).
- Never put text typed by buyers into HTML unescaped (`escapeHtml` in `server/lib/email.js` and `js/admin/admin-common.js`).

## Conventions
- "Go back" links ("Nazad na proizvode" ...) are never buttons: `<nav class="back-links"><a class="back-link" href="...">` first in `<main>` (arrow + text in the upper left corner; `.back-link` in `css/base/base.css`).
- CARD STANDARD (`css/base/base.css`, block "CARD STANDARD"): every card (Proizvodi, Usluge, Radionice, new ones) has the same order: photo, title (own place for 2 rows, cut after), other text right under it (cut at 4 rows), `<div class="card-foot">` with the price pinned right above the button, then the button. Proizvodi = `.card-grid` (4 in a row, 320px, square photos); Usluge and Radionice = `.card-grid.card-grid-3` (3 in a row, 360px, fixed height, 4:3 photos). Never fix card layout in page CSS: change the standard.
- `README.md` is the public description of the project for GitHub (structure, logic, protections, technologies): update it when one of those changes.
- Use tokens from `css/base/tokens.css` instead of hard-coded values.
- Keep one responsibility per file; keep specs in `specs/` updated when a page changes.
- Respect `prefers-reduced-motion` for animations.
- The product list (name, price, description, photo, stock) is only in the database, edited on the admin page "Proizvodi"; the products page, the order page and the order check all read it. Orders keep a copy of each product's name and price in `order_items`; cancelling gives the amounts back.
- Services: only in the database, edited on the admin page "Usluge" (like products); the Usluge page and the service page read them. A new service needs no new file.
- Workshops: they are in the database (table `custom_workshops`, edited on the admin page "Radionice": "Dodaj radionicu", "Izmeni", pictures); `WORKSHOPS` in `server/routes/workshops.js` holds them in memory and its one hardcoded entry is only the starting data. `site/workshops.html` (cards drawn by `js/site/workshops.js`), the workshop page (`workshop-signup.html?radionica=<id>`) and the cart load them from `GET /api/workshops(/:id)`. A new workshop needs no new file. A place is bought through the cart (mixed with products): the order holds it (`reserved`) while being paid, payment makes it `accepted` and sends the workshop e-mails, expiry or cancelling frees it. An order with only workshop places has delivery `radionica`, no date, and is `completed` as soon as it is paid (it can still be cancelled in the admin to refund). One name can hold one place per workshop round. A workshop id is stored in signups and the e-mail log: never change an id that already has signups. The admin board "Radionice" lanes: Aktivna (free places), Popunjena (all places taken; automatic), Završena (you mark it; "Vrati u aktivne" reopens it).

## Protections (where each one lives)
- Input is never trusted: every form is checked again on the server (`server/lib/validation.js`, `validateOrder` in `server.js`); text is trimmed and cut to `MAX_LENGTH` (`config.js`). Prices, names and stock always come from the database, never from the browser.
- SQL: every query uses `?` parameters. XSS: text typed by visitors is escaped (`escapeHtml` in `email.js` and `admin-common.js`, `escapeText` on the shop pages).
- Public folders: only `pages/`, `css/`, `js/`, `images/` are served; the database, code and `.env` are not reachable.
- Admin: HTTP Basic, user `admin`, password from `.env` compared with hashes in constant time (`timingSafeEqual`); 5 wrong passwords block the IP for 15 minutes; the whole `/pages/admin` folder and `/api/admin/*` need the login; without `ADMIN_PASSWORD` the admin stays locked (503); admin pages carry `noindex`.
- Rate limits (in memory, a restart clears them): contact form 5 per 10 min, "Obavesti me" 10 per 10 min (`notify-limit.js`), admin login lockout. Behind a proxy they need `trust proxy` (see Going live).
- Orders: saved with the stock use in one database transaction (`BEGIN IMMEDIATE` ... `COMMIT`), so stock cannot go below zero or be sold twice; workshop places are held (`reserved`) while an order waits for payment.
- Payment: the secret `ref` (128 random bits) is the only key; the page shows only order number, total and status; card data is never saved or logged; `no-referrer` and `Cache-Control: no-store`; 5 wrong cards lock the payment. With `ONLINE_PAYMENT: false` the server turns every order into pay-in-person even if a card is requested.
- Uploads: JPEG only (checked by the first bytes), at most 5 MB, saved under a name made by the server (products `<id>-<time>-<random>.jpg`, services `s-...`, gallery `g-...`, workshops `w-...`); gallery, services and workshops delete a file only when its name matches that pattern and it is in the matching upload folder, so the committed photos in `images/gallery/` are never deleted from the admin (removing one only hides it).
- Secrets: only in `.env` (not in git); the database and uploaded photos are not in git either.
- Known gaps: no CSRF token and no security headers (helmet/HSTS) yet; no automated tests; the card gateway is a fake.

## How the data is analysed (`server/routes/analytics.js`, admin page "Analiza podataka")
- Nothing is stored for the analysis: every request counts the `orders`, `order_items`, `workshop_signups`, `workshop_rounds` and `product_interest` rows again, so the numbers can never go out of step with the orders. All endpoints are inside the admin router (login required) and read-only.
- Definitions (written at the top of the file; change them there): a SALE is an order that is not cancelled and is `paid`, `cod` or an old `none` order; CANCELLED is a cancelled order (orders that expired unpaid are counted apart as "unpaid"); orders still waiting for the card are not counted yet; a removed workshop place counts as cancelled; money is the price copied into `order_items` (so price changes never rewrite history) minus `refunded_amount`. Days and months are in Serbian time (`TIME_ZONE`), the database keeps UTC.
- Endpoints: `analytics/workshops` (every workshop, round and person), `analytics/sales?year&month&day` (revenue of products and workshops, best sellers, per month and per day, round fill rates, most wanted items from `product_interest` and `workshop_interest`), `analytics/buyers` (one row per e-mail address), `analytics/cities` (delivery cities), `analytics/payment-ways` (card / in person / old).
- The page (`js/admin/admin-analytics.js`) sorts, filters and draws; charts are plain HTML/CSS (`admin-charts.js`, no library); "Izvezi u Excel" writes a real `.xlsx` in the browser (`xlsx-export.js`) with the tables as shown and the numbers behind the charts. The "interest" rows are never deleted, so they stay available for the analysis after people were told.

## Maintenance: how the site is kept running
- Content is edited on the admin pages, not in code: products, services, workshops, gallery photos, orders and workshop boards. Each admin button has a help text after 3 s of hovering (`js/admin/admin-hints.js`, `HINTS`).
- E-mail log (`emails` table, three admin pages): every e-mail with its result `sent`, `mock` (no verified domain, only logged) or `failed`; nothing is deleted automatically.
- Background job: `expireUnpaidOrders` runs every `PAYMENT_CHECK_SECONDS` (`payment.startExpiryCheck`); it cancels unpaid card orders and gives stock and places back.
- Database changes are automatic: `db.js` creates missing tables (`CREATE TABLE IF NOT EXISTS`) and adds missing columns to older databases (`ALTER TABLE`), so an old `data.db` still starts. The first services, gallery albums and workshop are copied into their tables once when those are empty.
- Backups: copy `server/data.db` together with `images/products/`, `images/workshops/`, `images/services/` and `images/gallery-uploads/` (none of these are in git). Restart the server after changing code or `.env`.
- Documentation: this file (every file and rule), `README.md` (public description), `specs/` (one handoff spec per page). Update them in the same change as the code.

## Going live (checklist)
- HTTPS is needed (a host with automatic HTTPS, or Caddy / nginx + certbot in front of the app, or Cloudflare "Full (strict)") and a domain name. The admin login and card data must never travel over plain HTTP.
- In `server/server.js` then add `app.set("trust proxy", 1)` (otherwise every visitor has the proxy's IP address and the admin login lockout and the contact limit hit everyone), redirect http to https, and send an HSTS header.
- Keep `server/data.db` and ALL photo folders on a persistent disk that survives redeploys, and back them up together: `images/products/`, `images/workshops/`, `images/services/` and `images/gallery-uploads/` (uploaded in the admin, in `.gitignore`) AND `images/gallery/` (the 79 original gallery photos). The albums, service pictures and the first workshop point at the originals through the database, so they are now content, not code: before deploying, decide where they live (committed copy is fine while the repo is the only host; on a host with an ephemeral disk move them to the persistent disk like the uploads) and include them in the backups. For a second site from this blueprint do NOT copy them: delete `images/gallery/` and the starter lists in `server/routes/gallery.js` (`FIRST_ALBUMS`), `services.js` (the first service) and `workshops.js` (`WORKSHOPS`), so it starts empty.
- Decide `ONLINE_PAYMENT` in `server/lib/config.js` (`true` only with a real provider in `payment.js`; `false` = every order is paid in person).
- Replace the fake gateway in `server/routes/payment.js` with a real provider (needs a registered business); with a real provider the card is typed on the provider's page, never on this server. Also needed: company details, terms and conditions and a return policy on the site.
- Set `BUYER_EMAIL_FROM` (verified Resend domain), `RESEND_API_KEY`, `ORDER_NOTIFY_EMAIL` and a strong `ADMIN_PASSWORD` in the host's settings (never in git).

## Open items
- Online payment is only a TEST gateway (`server/routes/payment.js`); a real provider and a registered business are needed before going live. Its endpoints have no signature check, because the fake gateway lives in the same server.
- Buyer e-mails are not really sent until a domain is verified in Resend (`BUYER_EMAIL_FROM`).
- The admin login needs HTTPS when the site goes online.
- E-mails have the logo (`images/logo.png`, inline attachment) but no illustrations yet; the shared look is `emailLayout` in `server/lib/email.js`.
- Gallery photo alt text is generic ("Weddings, photo 3").

## Working rules
### Scope of changes
- Only change what was explicitly asked for.
- Never make additional changes (refactors, renames, formatting, new features, dependency updates) unless asked.
- If you notice something else worth changing, mention it instead of doing it.

### Responsiveness
- All pages must be responsive and display correctly on mobile phones, tablets and desktops.
- They must work in different browsers (Chrome, Firefox, Safari, Edge).
- Apply this to every new page and component.
