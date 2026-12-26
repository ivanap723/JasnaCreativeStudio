# Jasna Creative Studio

Portfolio and online store for a creative studio (dried-flower arrangements, crochet products and other handmade things). Visitors browse the gallery and services, put products in a cart, order, buy places in workshops and write to the studio. Orders are currently **paid in person or on delivery**: online card payment is switched off (`ONLINE_PAYMENT: false`) and, if switched on, uses a **test** gateway. The owner runs everything from a password-protected admin area.

The site is in Serbian (Latin script). The code and the documentation are in English.

The goal of the code is to stay **simple and readable**, so the owner can keep extending it (real payments, more pages). There is **no build step** and no front-end framework.

## Contents
- [Features](#features)
- [Technologies](#technologies)
- [Getting started](#getting-started)
- [Project structure](#project-structure)
- [How it works](#how-it-works)
- [Protections](#protections)
- [Design](#design)
- [Going live](#going-live)
- [Known limits and next steps](#known-limits-and-next-steps)

## Features
**For visitors**
- Home page, photo gallery (carousels and a full-size viewer), services and workshops pages.
- Menu search with suggestions while typing (matches the beginning of words, at least 2 letters) and a results page.
- Products page with search; sold-out products are marked "Rasprodato".
- Cart kept in the browser, holding products and workshop places, then one order and one payment for everything: buyer details, and for products pickup or delivery (with an address search) and a wanted date at least 48 hours ahead.
- Card payment page (test mode) with a 5-minute countdown, used only when `ONLINE_PAYMENT` is on.
- Online payment is a switch (`ONLINE_PAYMENT` in `server/lib/config.js`). Off: every order is paid in person / on delivery and confirmed at once. On: the buyer chooses between card and paying in person.
- "Obavesti me kada bude dostupno" on sold-out products and on full or finished workshops: visitors leave an e-mail and are told when it is available again; the requests are counted in the sales analysis ("Traženi proizvodi" and "Tražene radionice").
- Workshops with a limited number of places, bought through the cart, and a contact form that e-mails the studio.

**For the owner (admin, password protected)**
- Admin "Analiza podataka" with three tabs, every table sortable by any column and every tab exportable to Excel ("Izvezi u Excel", a real `.xlsx` file, no library):
  - **Učesnici radionica:** every person who applied to a workshop, by round and date, with search and a filter for cancelled places.
  - **Prodaja:** revenue of a chosen year split between products and workshops, charts per month and per day (click a month or a day bar to filter everything below it), best sellers and revenue per product and workshop (charts open on demand), round fill rates, and the products and workshops people asked to be told about.
  - **Kupci:** buyers with what they bought, cancelled and left unpaid (click one to see their orders with status, linked to the order board), plus pie charts of delivery cities and of how orders are paid (online or in person).
- Orders as a kanban board (drag cards between Poručeno, Spremno, Dostavljeno, Otkazano); each card shows the order status and the payment status.
- Order filters: a text search, "contains this product or workshop" and the payment status.
- Workshop board (Aktivna, Popunjena, Završena), with the list of people who bought a place (name, e-mail, phone).
- Products: add, edit, hide, stock, photo upload (shrunk in the browser).
- Workshops: add and edit (title, fee, places, location, description, pictures) and move them between the lanes.
- Services and Gallery: add, edit and hide services with their pictures; choose which photos each gallery album shows (add, remove, reorder). No code changes are needed to change the content of the site.
- E-mail logs: order e-mails, workshop e-mails, messages from the contact form.

## Technologies
| Part | Technology |
|------|------------|
| Front end | Plain HTML, CSS and JavaScript (no framework, no bundler) |
| Back end | Node.js with [Express](https://expressjs.com) 5 |
| Database | SQLite through Node's built-in `node:sqlite` (one file, nothing to install) |
| E-mail | [Resend](https://resend.com) (HTTP API) |
| Address search | [Nominatim](https://nominatim.org) (OpenStreetMap), one search per button click |
| Fonts | Google Fonts |

Only one npm dependency: `express`. Needs a recent Node.js (developed on Node 24).

## Getting started
```bash
npm install
npm start
```
Open http://localhost:3000 (it forwards to `pages/index.html`). Restart the server after changing server code or `.env`.

Create a `.env` file in the project root (it is never committed):

| Variable | What it is for |
|----------|----------------|
| `ADMIN_PASSWORD` | Admin login (user `admin`). Without it the admin stays locked. |
| `RESEND_API_KEY` | E-mails through Resend. |
| `ORDER_NOTIFY_EMAIL` | Where "new order" and contact-form e-mails to the owner go. |
| `BUYER_EMAIL_FROM` | Sender for buyer e-mails (needs a verified Resend domain). While it is missing, buyer e-mails are only written to the e-mail log as "mock". |

The admin pages are in `pages/admin/`, starting at `/pages/admin/admin-orders.html`. Add products there first: the product list starts empty.

All settings you may want to change (port, 48 h minimum, payment time limit, limits, e-mail look) are in `server/lib/config.js`.

## Project structure
```
pages/     index.html, site/ (gallery, services, workshops, contact), shop/ (products, cart, payment, search), admin/ (password protected)
css/       base/ (tokens.css: colors, fonts, sizes, change the look here first; base.css, layout.css), shop/, site/, admin/
js/        one small script per job, in shared/ (every page), shop/ (products, cart, payment), site/ (gallery, contact, workshops), admin/
images/    gallery/, crochet-corner.png, logo.png, products/ and gallery-uploads/ (uploaded photos)
server/    server.js (Express app), routes/ (the API), lib/ (database, settings, e-mails, checks), data.db (not committed)
specs/     one design handoff spec per page
CLAUDE.md  detailed notes on every file and rule (for the owner and AI assistants)
```

Server files (`routes/` = the API, `lib/` = helpers, `server.js` at the top):

| File | Job |
|------|-----|
| `server.js` | Express app, public API, order creation, serves the website files |
| `config.js` | Every setting in one place |
| `db.js` | Creates the SQLite tables and adds new columns to older databases |
| `products.js` | Product list API and the helpers the admin uses |
| `payment.js` | Test payment gateway, payment status, cancelling unpaid orders |
| `admin/` | Admin login (`index.js`) and one file of `/api/admin/*` routes per module (orders, products, e-mails, workshops, services, gallery) |
| `order-actions.js` (in `lib/`) | The order rules: status changes, giving stock and money back, removing one workshop place |
| `email.js`, `workshop-email.js` | E-mails and the e-mail log |
| `gallery.js` | Gallery albums and photos (database), edited on the admin page "Galerija" |
| `services.js` | Services (title, short and long text, pictures) shown on the Usluge page, edited on the admin page "Usluge" |
| `workshops.js` | Workshops (title, fee, places) and the helpers that hold, confirm and free a place |
| `contact.js`, `validation.js` | Contact form and the shared input checks |
| `analytics.js` | Read-only numbers for the admin page "Analiza podataka" |
| `restock.js`, `notify-limit.js` | "Obavesti me kada bude dostupno": e-mails the people who asked, and limits the requests |

## How it works
### Orders
1. The buyer fills the cart page. The server **checks everything again** (products, amounts, stock, details, date 48 h ahead). The browser is never trusted.
2. In one database transaction the server saves the order as `pending` / payment `unpaid` and subtracts the stock, so an order can never exist without its stock being used. Name and price of each product are copied into `order_items`, so later edits do not change old orders.
3. The buyer is sent to the payment page. After a successful payment the order is `paid` and the owner and the buyer get their e-mails. If the buyer pays in person / on delivery (or `ONLINE_PAYMENT` is `false`, then this is the only way), there is no payment page: the order is saved with payment `cod`, the e-mails go out at once, held workshop places are confirmed, and an order with only workshop places is finished immediately.
4. The owner moves the order: `pending` <-> `ready` -> `completed`, or `cancelled` (gives the stock back, refunds a paid order). Each change e-mails the buyer.

### Payment (test mode)
`server/routes/payment.js` is a **fake gateway** built like a real one: create a payment, send the buyer to a payment page, charge the card, mark the order paid. Nothing is really charged.

| Payment status | Meaning |
|----------------|---------|
| `unpaid` | Waiting for the payment |
| `failed` | Card declined (the buyer may retry) |
| `paid` | Paid |
| `expired` | Not paid within 5 minutes: order cancelled, stock returned |
| `refunded` | A paid order was cancelled |
| `cod` | Pay in person / on delivery (no payment page) |
| `none` | Old orders from before online payment |

An unpaid order cannot be marked as ready. Test cards: `4242 4242 4242 4242` succeeds, `4000 0000 0000 0002` is declined.

To use a real provider, replace `createPayment` and `chargeCard` in `server/routes/payment.js`.

### Workshops
Workshops are in the database (title, fee, places, location, description, pictures) and are added and edited on the admin page, so a new workshop needs no new file; the one workshop written in `server/routes/workshops.js` is only the starting data, copied into the table once. A place is bought through the cart like a product, and can be mixed with products in one order: the order **holds** the place while it is being paid (so two buyers cannot get the last one), payment confirms it and sends the workshop e-mails, and not paying within 5 minutes or cancelling the order frees it. An order with only workshop places has nothing to deliver, so it is finished as soon as it is paid (the owner can still cancel it to refund). One place can be removed from either admin page (the workshop board or the order card): it is freed, that order line is marked cancelled, only the price of that place is refunded (the total refunded can never exceed what was paid), and the person gets one e-mail. Removing the last line cancels the order; an order that also holds products stays open, and cancelling it later refunds only the rest and says so in the e-mail. Each workshop round has a date (set in the admin, shown on the site),; the admin page "Analiza podataka" lists every participant of every round. The admin can mark a workshop finished or reopen it, which starts a new round.

### Data
- `server/data.db` (SQLite): products, orders and items, workshops and their signups and rounds, services, gallery albums, the "tell me when available" requests and the e-mail log. Created automatically on the first start; an older database gets the missing tables and columns added by itself.
- Uploaded photos: `images/products/`, `images/workshops/`, `images/services/` and `images/gallery-uploads/`. The database stores only the file names, so **back up the database and these folders together**. The original gallery photos in `images/gallery/` are part of the code (committed) and are never deleted from the admin.
- The studio's identity (name, owner, address, e-mail, Instagram) is one file, `js/shared/site-config.js`, used by the pages and the server.

### Shared and modular
The project is a **blueprint**: a shared core plus feature modules that live in their own files, so a second shop can keep some and drop others.

- **Shared core:** the identity file, design tokens, page layout and menu, the Express server and settings, the database setup, e-mails, the admin login and admin shell.
- **Modules:** Gallery, Services, Contact, Shop (products, cart, orders), Online payment (a switch), Workshops, "Obavesti me" alerts and the Analysis page. Each has its own pages, scripts, server route file and tables; workshops need the shop (a place is bought through the cart), and the analysis and alerts read shop and workshop data.
- **To add or remove a module** you edit only a few registration lines: the menu (`js/shared/layout.js`), the menu search (`js/shared/site-search.js`), the admin tabs (`js/admin/admin-common.js`), the routes in `server/server.js` and the tables in `server/lib/db.js`. The full file list per module and the checklist are in [CLAUDE.md](CLAUDE.md#architecture-what-is-shared-what-is-a-module).
- **For another studio** change `site-config.js`, `css/base/tokens.css`, the e-mail colours and logo, the page texts and `.env`; the products, services, workshops and photos are entered in the admin.
- **Online payment** is the one real switch: `ONLINE_PAYMENT` in `server/lib/config.js` (`false`: every order is paid in person and confirmed at once; `true`: the buyer also can pay by card).
- Honest limit: this is modularity by file, not a plug-in loader, and the admin routes are still one router file.

### Data analysis
The admin page "Analiza podataka" works straight from the orders; nothing extra is stored, so the numbers always match the orders. A **sale** is an order that is not cancelled and is paid by card, paid in person or an old order; orders that expired unpaid are counted apart and cancelled orders are not sales. Money comes from the prices copied into each order, minus refunds, and days and months follow Serbian time. The tabs show workshop participants by round, revenue of products and workshops per year, month and day with best sellers, round fill rates and most wanted sold-out items, and buyers with their delivery cities and payment ways. Tables sort and filter, charts are plain HTML/CSS, and each tab exports to a real Excel file made in the browser.

### Maintenance
- All content is edited on the admin pages; each admin button explains itself after hovering for 3 seconds.
- Every e-mail is logged (sent, mock or failed) and shown on three admin pages; nothing is deleted automatically.
- A background check every 30 seconds cancels card orders not paid in time and returns the stock and workshop places.
- To back up: copy `server/data.db` and the upload folders. Restart the server after changing code or `.env`.
- Keep `README.md`, `CLAUDE.md` and `specs/` updated in the same change as the code.

## Protections
- **Input is never trusted:** every form is validated again on the server (`server/lib/validation.js`, order checks in `server/server.js`); text is trimmed and cut to a maximum length.
- **SQL injection:** all queries use parameters (`?`), never text glued into SQL.
- **XSS:** text typed by visitors is escaped before it goes into HTML pages or e-mails (`escapeHtml`).
- **Only the website folders are public:** just `pages/`, `css/`, `js/` and `images/` are served. The database, the code and `.env` are never reachable.
- **Admin login:** HTTP Basic, password compared in constant time, 5 wrong passwords block that IP address for 15 minutes. Admin pages and `/api/admin/*` all need the login.
- **Contact form:** at most 5 messages per visitor per 10 minutes.
- **Stock safety:** orders and cancellations run in database transactions; stock cannot go below zero or be sold twice.
- **Payment:** the secret reference in the payment page address is the only key and is not guessable (128 bits). The page shows only order number, total and status. Card data is never saved or logged. The link is not passed to other sites (`no-referrer`), payment answers are not cached (`no-store`), and after 5 wrong or declined cards the payment is locked until the order expires.
- **Photos:** only JPEG (checked by the first bytes), at most 5 MB, saved under a name chosen by the server; gallery, service and workshop uploads can only delete files they created.
- **Alerts form:** "Obavesti me" is limited to 10 requests per visitor per 10 minutes, so it cannot be used to fill other people's inboxes.
- **Pay in person:** with `ONLINE_PAYMENT` off the server ignores a card request, whatever the browser sends.
- **CSRF:** admin requests that change something are refused when the browser says they come from another website (`Sec-Fetch-Site` / `Origin`, in `server/routes/admin/index.js`).
- **Security headers:** frame blocking, no content-type guessing, a limited referrer, and HSTS once the site runs on HTTPS (`server/server.js`).
- **Not yet done:** no Content-Security-Policy; the counters behind the limits are kept in memory and start from zero after a restart.
- **Secrets:** passwords and API keys are only in `.env`, which is not in git. The database and uploaded photos are not in git either.

## Design
- Peach-cream background on every page, flowing cursive headings (Dancing Script), soft rounded body text (Nunito), a rose menu (Comfortaa) and illustrated pink buttons. The admin pages use darker, bolder text and clearer edges (set at the top of `css/admin/admin.css`).
- Colors, fonts, sizes and spacing are tokens in `css/base/tokens.css`; other CSS uses them instead of hard-coded values.
- Responsive for phones, tablets and desktops; works in current Chrome, Firefox, Safari and Edge.
- Animations (glitter that follows the cursor, the sparkles around the title) respect `prefers-reduced-motion`.
- One handoff spec per page is in `specs/`.

## Going live
- **HTTPS** is required (a host with automatic HTTPS, Caddy or nginx with certbot in front of the app, or Cloudflare "Full (strict)"), and a domain name. Then set `app.set("trust proxy", 1)` in `server/server.js`, redirect http to https and add an HSTS header. Without `trust proxy`, every visitor looks like the proxy and the login lockout would hit everyone.
- Keep `server/data.db` and **all photo folders** on a **persistent disk** and back them up together: `images/products/`, `images/workshops/`, `images/services/`, `images/gallery-uploads/` and also `images/gallery/` (the original gallery photos, which the database albums, a service and the first workshop point at). Decide where those originals live before deploying. A second site made from this blueprint should not copy them and starts empty.
- Decide `ONLINE_PAYMENT` in `server/lib/config.js`: `true` only with a real payment provider, `false` means every order is paid in person.
- Set the `.env` values in the host's settings, never in git.
- Replace the fake payment gateway with a real provider (needs a registered business), and add company details, terms and a return policy to the site.
- Verify a domain in Resend and set `BUYER_EMAIL_FROM`.

## Known limits and next steps
- The payment is a test gateway only.
- Buyer e-mails are not really sent until a domain is verified in Resend.
- A buyer who leaves the payment page cannot resume that payment (a payment link in the e-mail would fix it); an unpaid order is cancelled after 5 minutes.
- Gallery photo descriptions (alt text) are generic.
- The admin login needs HTTPS when the site is online.
- There are no automated tests yet.
