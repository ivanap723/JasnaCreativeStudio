// Database: one SQLite file (server/data.db), created automatically on first run.
// Uses Node's built-in sqlite module, so there is nothing extra to install.
const { DatabaseSync } = require("node:sqlite");
const path = require("path");

const db = new DatabaseSync(path.join(__dirname, "..", "data.db"));

// Tables are created only if they do not exist yet, so this is safe to run every start.
db.exec(`
  CREATE TABLE IF NOT EXISTS orders (
    id             INTEGER PRIMARY KEY,
    product        TEXT NOT NULL,                       -- e.g. 'Venčić M'
    colors         TEXT NOT NULL,                       -- old orders only: chosen colors, comma separated (empty now)
    base           TEXT,                                -- old orders only: chosen base
    buyer_name     TEXT NOT NULL,
    buyer_email    TEXT NOT NULL,
    buyer_phone    TEXT NOT NULL,
    delivery       TEXT NOT NULL,                       -- 'preuzimanje' (pickup) or 'dostava' (delivery)
    address        TEXT,                                -- only for delivery
    wanted_date    TEXT NOT NULL,                       -- yyyy-mm-dd, at least 48h after ordering
    status         TEXT NOT NULL DEFAULT 'pending',     -- 'pending' -> 'ready' -> 'completed'
    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP  -- when the order was placed (UTC)
  );

  -- The products of an order (the cart). Name and price are copied, so later edits of a product do not change old orders.
  CREATE TABLE IF NOT EXISTS order_items (
    id         INTEGER PRIMARY KEY,
    order_id   INTEGER NOT NULL,
    product_id INTEGER,            -- the product it was (to give the stock back); the product may be deleted later
    name       TEXT NOT NULL,
    price      REAL NOT NULL,      -- euros, per piece
    quantity   INTEGER NOT NULL
  );

  -- Log of every email the server sent (or pretended to send). Nothing is deleted automatically.
  CREATE TABLE IF NOT EXISTS emails (
    id          INTEGER PRIMARY KEY,
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,  -- UTC
    order_id    INTEGER,                                  -- which order it was about (orders only)
    workshop_id TEXT,                                     -- which workshop it was about (workshops only)
    kind        TEXT NOT NULL,   -- order e-mails: 'owner_new_order', 'pending', 'ready', 'completed', 'cancelled';
                                 -- workshop e-mails: 'owner_workshop_signup', 'owner_workshop_full', 'workshop_accepted', 'workshop_full';
                                 -- contact form: 'owner_contact_message'
    recipient   TEXT NOT NULL,
    subject     TEXT NOT NULL,
    body        TEXT NOT NULL,   -- the full text of the email
    result      TEXT NOT NULL,   -- 'sent', 'mock' (pretend mode, not sent) or 'failed'
    error       TEXT             -- why it failed
  );

  -- Which workshops you marked as finished (Završena). Active / full is worked out from the signups.
  CREATE TABLE IF NOT EXISTS workshop_state (
    workshop_id TEXT PRIMARY KEY,
    finished    INTEGER NOT NULL DEFAULT 0,  -- 1 = finished
    round       INTEGER NOT NULL DEFAULT 1   -- goes up by 1 each time you reopen it: places start from 0 again
  );

  -- Everyone who applied for a workshop, also when it was already full (to see the interest).
  CREATE TABLE IF NOT EXISTS workshop_signups (
    id          INTEGER PRIMARY KEY,
    workshop_id TEXT NOT NULL,        -- id of the workshop, see WORKSHOPS in server/routes/workshops.js
    name        TEXT NOT NULL,
    email       TEXT NOT NULL,
    phone       TEXT NOT NULL,
    status      TEXT NOT NULL,        -- 'accepted' (paid, took a place), 'reserved' (held while the order is being paid), 'cancelled' (order cancelled or not paid: place free again) or 'full' (old: no places were left)
    round       INTEGER NOT NULL DEFAULT 1,   -- the workshop's round when the person applied; only the current round counts
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP   -- UTC
  );
`);

// Databases created before "rounds" existed: add the column (everything so far is round 1).
for (const table of ["workshop_state", "workshop_signups"]) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((column) => column.name === "round")) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN round INTEGER NOT NULL DEFAULT 1`);
  }
}

// A database created before workshop e-mails existed: add the column that tells which workshop an e-mail was about.
if (!db.prepare("PRAGMA table_info(emails)").all().some((column) => column.name === "workshop_id")) {
  db.exec("ALTER TABLE emails ADD COLUMN workshop_id TEXT");
}

// The colors and bases of the old order forms are gone: remove their table from older databases.
db.exec("DROP TABLE IF EXISTS options");

// The product list, edited on the admin page "Proizvodi" (it starts empty).
db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    price       REAL NOT NULL,                -- in euros
    description TEXT NOT NULL DEFAULT '',
    image       TEXT,                         -- file name inside images/products/ (NULL = no photo yet)
    visible     INTEGER NOT NULL DEFAULT 1,   -- 1 = shown on the website
    quantity    INTEGER NOT NULL DEFAULT 10   -- units left; each order subtracts, 0 = shown as sold out
  );
`);
// "Dimenzije" came later: the text that used to be the product's "Opis" moves there once, and "Opis" starts empty.
if (!db.prepare("PRAGMA table_info(products)").all().some((column) => column.name === "dimensions")) {
  db.exec("ALTER TABLE products ADD COLUMN dimensions TEXT NOT NULL DEFAULT ''");
  db.exec("UPDATE products SET dimensions = description, description = ''");
}
// The pictures of every product (admin page "Proizvodi"), in the order shown; the first one is also kept in products.image
// (the cart and the order pages use that one). file: file name inside images/products/.
db.exec(`
  CREATE TABLE IF NOT EXISTS product_photos (
    id         INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL,
    file       TEXT NOT NULL,
    position   INTEGER NOT NULL
  );
`);
// A product that had its single photo before there were several: that photo becomes its first picture.
db.exec(`
  INSERT INTO product_photos (product_id, file, position)
  SELECT id, image, 1 FROM products
  WHERE image IS NOT NULL AND image != '' AND NOT EXISTS (SELECT 1 FROM product_photos WHERE product_id = products.id)
`);
// A database created before products were editable: orders remember which product they were for (to give the stock back).
if (!db.prepare("PRAGMA table_info(orders)").all().some((column) => column.name === "product_id")) {
  db.exec("ALTER TABLE orders ADD COLUMN product_id INTEGER");
}

// A database created before workshops could be bought in the cart: order lines may be workshop places,
// and a signup remembers the order it belongs to.
if (!db.prepare("PRAGMA table_info(order_items)").all().some((column) => column.name === "workshop_id")) {
  db.exec("ALTER TABLE order_items ADD COLUMN workshop_id TEXT");   // set for a workshop place (product_id is then NULL)
}
if (!db.prepare("PRAGMA table_info(workshop_signups)").all().some((column) => column.name === "order_id")) {
  db.exec("ALTER TABLE workshop_signups ADD COLUMN order_id INTEGER");   // the order that bought the place
}

// A database created before online payment existed: orders get a payment status. Old orders get 'none' (no online payment).
if (!db.prepare("PRAGMA table_info(orders)").all().some((column) => column.name === "payment_status")) {
  db.exec(`
    ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'none';  -- 'none' (old order), 'unpaid', 'failed' (card declined, can retry), 'paid', 'expired' (not paid in time, cancelled), 'refunded'
    ALTER TABLE orders ADD COLUMN payment_reference TEXT;                       -- secret code that identifies the payment (in the payment page address)
    ALTER TABLE orders ADD COLUMN paid_at TEXT;                                 -- when it was paid (UTC)
  `);
}

// A database created before part of an order could be refunded (a workshop person removed from the list).
if (!db.prepare("PRAGMA table_info(orders)").all().some((column) => column.name === "refunded_amount")) {
  db.exec("ALTER TABLE orders ADD COLUMN refunded_amount REAL NOT NULL DEFAULT 0");   // euros already given back to the buyer's card
}

// A database created before one workshop place of an order could be removed: order lines get a "cancelled" flag.
// Places removed earlier (their signup is cancelled while the order is still open) are marked as cancelled too.
if (!db.prepare("PRAGMA table_info(order_items)").all().some((column) => column.name === "cancelled")) {
  db.exec("ALTER TABLE order_items ADD COLUMN cancelled INTEGER NOT NULL DEFAULT 0");   // 1 = this workshop place was removed and refunded
  db.exec(`
    UPDATE order_items SET cancelled = 1
    WHERE workshop_id IS NOT NULL
      AND order_id IN (SELECT id FROM orders WHERE status != 'cancelled')
      AND EXISTS (SELECT 1 FROM workshop_signups s WHERE s.order_id = order_items.order_id AND s.workshop_id = order_items.workshop_id)
      AND NOT EXISTS (SELECT 1 FROM workshop_signups s WHERE s.order_id = order_items.order_id AND s.workshop_id = order_items.workshop_id AND s.status IN ('accepted', 'reserved'))
  `);
}

// The date of each workshop round (set on the admin page "Radionice"): the current date of the workshop and the record
// of when earlier rounds took place. Rounds without a row have no date yet.
db.exec(`
  CREATE TABLE IF NOT EXISTS workshop_rounds (
    workshop_id TEXT NOT NULL,
    round       INTEGER NOT NULL,
    event_date  TEXT,              -- 'YYYY-MM-DD', NULL = no date yet
    PRIMARY KEY (workshop_id, round)
  );
`);

// People who asked to be told when a sold-out product is available again ("Obavesti me kada bude dostupno").
// notified_at is set once the e-mail was sent (or recorded in pretend mode); the rows stay, they show what was asked for most.
db.exec(`
  CREATE TABLE IF NOT EXISTS product_interest (
    id          INTEGER PRIMARY KEY,
    product_id  INTEGER NOT NULL,
    email       TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,   -- UTC
    notified_at TEXT                                       -- UTC, NULL = still waiting
  );
`);

// The same for workshops: people who asked to be told when a workshop that is full or finished can be joined again.
db.exec(`
  CREATE TABLE IF NOT EXISTS workshop_interest (
    id          INTEGER PRIMARY KEY,
    workshop_id TEXT NOT NULL,
    email       TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,   -- UTC
    notified_at TEXT                                       -- UTC, NULL = still waiting
  );
`);

// Workshops added on the admin page "Radionice" (the first one, in WORKSHOPS in server/routes/workshops.js, is written in the code).
// They are loaded into WORKSHOPS when the server starts. image: file name inside images/workshops/.
db.exec(`
  CREATE TABLE IF NOT EXISTS custom_workshops (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    price       REAL NOT NULL,                              -- euros per person
    places      INTEGER NOT NULL,
    image       TEXT NOT NULL,
    location    TEXT NOT NULL,
    description TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP     -- UTC
  );
`);

// The pictures of every workshop (admin page "Radionice"), in the order they are shown. file: path inside images/,
// e.g. "workshops/w-123.jpg" (uploaded) or "gallery/new-year/4.jpg" (committed with the site).
db.exec(`
  CREATE TABLE IF NOT EXISTS workshop_photos (
    id          INTEGER PRIMARY KEY,
    workshop_id TEXT NOT NULL,
    file        TEXT NOT NULL,
    position    INTEGER NOT NULL
  );
`);

// Services (admin page "Usluge"): the cards on the Usluge page and the page of each service. summary: the short text on the card,
// details: the text on the service page. The pictures are in service_photos (file: path inside images/, like workshop_photos).
db.exec(`
  CREATE TABLE IF NOT EXISTS services (
    id         INTEGER PRIMARY KEY,
    title      TEXT NOT NULL,
    summary    TEXT NOT NULL DEFAULT '',
    details    TEXT NOT NULL DEFAULT '',
    visible    INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP     -- UTC
  );
  CREATE TABLE IF NOT EXISTS service_photos (
    id         INTEGER PRIMARY KEY,
    service_id INTEGER NOT NULL,
    file       TEXT NOT NULL,
    position   INTEGER NOT NULL
  );
`);

// Gallery (admin page "Galerija"): the albums (carousels) on the Galerija page and their photos in order.
// file: path inside images/ (old photos "gallery/<folder>/N.jpg", uploaded ones "gallery-uploads/g-....jpg").
db.exec(`
  CREATE TABLE IF NOT EXISTS gallery_albums (
    id       INTEGER PRIMARY KEY,
    title    TEXT NOT NULL,
    position INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS gallery_photos (
    id       INTEGER PRIMARY KEY,
    album_id INTEGER NOT NULL,
    file     TEXT NOT NULL,
    position INTEGER NOT NULL
  );
`);

module.exports = db;
