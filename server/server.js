// Web server: serves the website files and the /api endpoints. Start it with: npm start
const express = require("express");
const path = require("path");
const db = require("./lib/db");
const payment = require("./routes/payment");
const { WORKSHOPS, PlaceError, reservePlace, confirmPlaces, sameNameKey } = require("./routes/workshops");
const { cleanText, isRealDate, validateContact, ADDRESS_PATTERN, ADDRESS_ERROR } = require("./lib/validation");
const { inTransaction } = require("./lib/transaction");

const { PORT, ONLINE_PAYMENT, TIME_ZONE, MIN_PREPARATION_HOURS, MAX_ORDER_MONTHS, MAX_ITEM_QUANTITY, MAX_ORDER_ITEMS, MAX_LENGTH } = require("./lib/config");

const app = express();
app.use(express.json());   // lets routes read JSON sent by the browser as req.body

// Security headers: instructions the browser follows for every answer of this server.
app.use((req, res, next) => {
  res.set("X-Frame-Options", "DENY");                                   // no other website may show our pages in a frame (clickjacking)
  res.set("X-Content-Type-Options", "nosniff");                         // the browser trusts the file type we send and does not guess
  res.set("Referrer-Policy", "strict-origin-when-cross-origin");        // other sites only learn our address, not the page (or its secret link)
  // HSTS: "use only HTTPS for this site from now on". Sent only on an HTTPS request (browsers ignore it on plain HTTP anyway),
  // so it starts working by itself once the site is live with HTTPS and `trust proxy` (see "Going live" in CLAUDE.md).
  if (req.secure) res.set("Strict-Transport-Security", "max-age=31536000");
  next();
});

// Earliest allowed date as yyyy-mm-dd, in Serbian time (the 'sv-SE' format happens to be yyyy-mm-dd).
function earliestOrderDate() {
  const earliest = new Date(Date.now() + MIN_PREPARATION_HOURS * 60 * 60 * 1000);
  return earliest.toLocaleDateString("sv-SE", { timeZone: TIME_ZONE });
}

// Latest allowed date as yyyy-mm-dd, in Serbian time: today + MAX_ORDER_MONTHS months.
function latestOrderDate() {
  const [year, month, day] = new Date().toLocaleDateString("sv-SE", { timeZone: TIME_ZONE }).split("-").map(Number);
  const latest = new Date(Date.UTC(year, month - 1 + MAX_ORDER_MONTHS, day));
  return latest.toISOString().slice(0, 10);
}

class OutOfStockError extends Error {}

// Checks the data sent by the order form. Returns { error } or { order } (cleaned data).
// Never trust the browser: anyone can send anything to this address.
function validateOrder(body) {
  // The cart: [{ product_id, quantity }]. The same product listed twice is added up.
  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length < 1 || rawItems.length > MAX_ORDER_ITEMS) return { error: "Korpa je prazna." };
  const wanted = new Map();          // product id -> amount
  const workshopPeople = new Map();  // workshop id -> the people who come: [{ name, email, phone }]
  for (const raw of rawItems) {
    if (typeof raw?.workshop_id === "string") {
      if (!Object.hasOwn(WORKSHOPS, raw.workshop_id)) return { error: "Nepoznata radionica." };
      if (workshopPeople.has(raw.workshop_id)) return { error: "Radionica je već u korpi." };
      // Every person who comes needs their own name, e-mail and phone; two people cannot have the same full name.
      const rawPeople = Array.isArray(raw.people) ? raw.people : [];
      if (rawPeople.length < 1 || rawPeople.length > WORKSHOPS[raw.workshop_id].places) return { error: "Upišite podatke za svaku osobu koja dolazi na radionicu." };
      const people = [];
      for (const rawPerson of rawPeople) {
        const person = validateContact(rawPerson?.name, rawPerson?.email, rawPerson?.phone);
        if (person.error) return { error: person.error };
        if (people.some((other) => sameNameKey(other.name) === sameNameKey(person.name))) return { error: "Dve prijavljene osobe ne mogu imati isto ime i prezime." };
        people.push(person);
      }
      workshopPeople.set(raw.workshop_id, people);
      continue;
    }
    const productId = Number(raw?.product_id);
    const quantity = Number(raw?.quantity);
    if (!Number.isInteger(productId) || !Number.isInteger(quantity) || quantity < 1) return { error: "Neispravna količina." };
    wanted.set(productId, (wanted.get(productId) || 0) + quantity);
  }
  const items = [];
  for (const [productId, quantity] of wanted) {
    if (quantity > MAX_ITEM_QUANTITY) return { error: `Najviše ${MAX_ITEM_QUANTITY} komada jednog proizvoda.` };
    const product = db.prepare("SELECT id, name, price, quantity FROM products WHERE id = ? AND visible = 1").get(productId);
    if (!product) return { error: "Neki proizvod iz korpe više nije dostupan." };
    if (product.quantity < quantity) return { error: `Proizvoda „${product.name}“ nema u traženoj količini.` };
    items.push({ product_id: product.id, workshop_id: null, name: product.name, price: product.price, quantity });
  }
  // A workshop is one line with the workshop's title and fee; the amount is the number of people. Whether the places are free is checked when the order is saved.
  for (const [id, people] of workshopPeople) items.push({ product_id: null, workshop_id: id, name: WORKSHOPS[id].title, price: WORKSHOPS[id].price, quantity: people.length, people });

  const buyer = validateContact(body.buyer_name, body.buyer_email, body.buyer_phone);
  if (buyer.error) return { error: buyer.error };
  const { name: buyer_name, email: buyer_email, phone: buyer_phone } = buyer;

  // Pickup / delivery and the date are only for products. An order with only workshop places has delivery 'radionica' and no date.
  let delivery = "radionica";
  let address = null;
  let wanted_date = "";
  if (items.some((item) => item.product_id)) {
    delivery = body.delivery;
    if (delivery !== "preuzimanje" && delivery !== "dostava") return { error: "Izaberite preuzimanje ili dostavu." };
    address = delivery === "dostava" ? cleanText(body.address, MAX_LENGTH.address) : null;
    if (delivery === "dostava" && !address) return { error: "Upišite adresu za dostavu." };
    if (delivery === "dostava" && !ADDRESS_PATTERN.test(address)) return { error: ADDRESS_ERROR };

    wanted_date = body.wanted_date;
    if (!isRealDate(wanted_date)) return { error: "Izaberite datum." };
    if (new Date(`${wanted_date}T00:00:00Z`).getUTCDay() === 0) return { error: "Nedeljom ne radimo. Izaberite drugi datum." };
    if (wanted_date < earliestOrderDate()) return { error: `Izaberite datum koji je najmanje ${MIN_PREPARATION_HOURS} sati od danas.` };
    if (wanted_date > latestOrderDate()) return { error: `Izaberite datum najviše ${MAX_ORDER_MONTHS} meseca unapred.` };
  }

  // Card (default) or pay on delivery / in person (products and workshops alike).
  const payment_method = !ONLINE_PAYMENT || body.payment_method === "cod" ? "cod" : "card";   // ONLINE_PAYMENT off: always in person

  return {
    // product: a short text for the order list and e-mail subjects, e.g. "2 × Venčić S, Ikebana M".
    order: { items, total: items.reduce((sum, item) => sum + item.price * item.quantity, 0),
      product: items.map((item) => (item.quantity > 1 ? `${item.quantity} × ${item.name}` : item.name)).join(", "), buyer_name, buyer_email, buyer_phone, delivery, address, wanted_date, payment_method },
  };
}

// Saves a validated order and uses up the stock as ONE unit of work (a transaction): either everything
// happens or nothing does, so an order can never be saved without its stock being subtracted.
// Returns the new order number; throws OutOfStockError or PlaceError (the order is then not saved at all).
function saveOrder(order, paymentReference) {
  const useStock = db.prepare(
    "UPDATE products SET quantity = quantity - ? WHERE id = ? AND visible = 1 AND quantity >= ?"
  );
  // The ? marks are filled in separately from the SQL text, so nothing a buyer types can change the query.
  const insertOrder = db.prepare(
    `INSERT INTO orders (product, colors, buyer_name, buyer_email, buyer_phone, delivery, address, wanted_date, payment_status, payment_reference)
     VALUES (?, '', ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertItem = db.prepare("INSERT INTO order_items (order_id, product_id, workshop_id, name, price, quantity) VALUES (?, ?, ?, ?, ?, ?)");

  return inTransaction(() => {   // a thrown error undoes every subtraction made so far
    for (const item of order.items) {
      if (!item.product_id) continue;   // a workshop place: no stock
      // changes === 0 means: product gone, hidden, or not enough left (checked again, right now).
      if (useStock.run(item.quantity, item.product_id, item.quantity).changes === 0) throw new OutOfStockError();
    }
    const result = insertOrder.run(order.product, order.buyer_name, order.buyer_email,
      order.buyer_phone, order.delivery, order.address, order.wanted_date, order.payment_method === "cod" ? "cod" : "unpaid", paymentReference);
    const id = Number(result.lastInsertRowid);
    // Order numbers can be reused after an order row was deleted by hand: never inherit its old items.
    db.prepare("DELETE FROM order_items WHERE order_id = ?").run(id);
    for (const item of order.items) {
      insertItem.run(id, item.product_id, item.workshop_id, item.name, item.price, item.quantity);
      // A workshop place is held for this buyer until the order is paid (or expires).
      if (item.workshop_id) for (const person of item.people) reservePlace(item.workshop_id, person, id);
    }
    // Pay in person: nothing to wait for, so held workshop places are confirmed now, and an order with only
    // workshop places has nothing to prepare (same as a paid one).
    if (order.payment_method === "cod") {
      confirmPlaces(id);
      if (order.delivery === "radionica") db.prepare("UPDATE orders SET status = 'completed' WHERE id = ?").run(id);
    }
    return id;
  });
}

// POST /api/orders -> saves a new order with status 'pending' and payment 'unpaid', and answers with the payment page address.
// The e-mails are sent only after the payment succeeded (server/routes/payment.js).
app.post("/api/orders", (req, res) => {
  const { error, order } = validateOrder(req.body ?? {});
  if (error) return res.status(400).json({ error });

  const { reference, url } = payment.createPayment();
  let id;
  try {
    id = saveOrder(order, reference);
  } catch (err) {
    if (err instanceof OutOfStockError) {
      return res.status(409).json({ error: "Neki proizvod iz korpe je upravo rasprodat. Osvežite korpu." });
    }
    if (err instanceof PlaceError) return res.status(409).json({ error: err.message });   // workshop full, finished or already booked by this name
    throw err;
  }

  // Pay on delivery: no payment page; the owner and buyer e-mails go out right away.
  if (order.payment_method === "cod") {
    payment.sendPaidEmails(id);
    return res.status(201).json({ id, payment_url: null });
  }
  res.status(201).json({ id, payment_url: url });
});

// GET /api/order-rules -> the limits the order forms show and check (same values the server enforces).
app.get("/api/order-rules", (req, res) => res.json({ minPreparationHours: MIN_PREPARATION_HOURS, maxOrderMonths: MAX_ORDER_MONTHS, onlinePayment: ONLINE_PAYMENT }));

// GET /api/products -> the product list for the products page (server/routes/products.js).
app.use(require("./routes/products").router);

// Payment page and the (test) payment gateway.
app.use(payment.router);

// Workshop signups.
app.use(require("./routes/workshops").router);
app.use(require("./routes/services").router);
app.use(require("./routes/gallery").router);

// Contact form messages (sent to you by e-mail).
app.use(require("./routes/contact").router);

// Admin pages and routes (login required). Must come before the static files below.
app.use(require("./routes/admin"));

// The website itself. ONLY these folders are public: never serve the whole project folder,
// because it also holds the database (server/data.db), the code and your settings.
for (const folder of ["pages", "css", "js", "images"]) {
  app.use(`/${folder}`, express.static(path.join(__dirname, "..", folder)));
}
// The home page lives in pages/, so the bare address forwards there.
app.get("/", (req, res) => res.redirect("/pages/index.html"));

payment.startExpiryCheck();   // cancels orders that were not paid in time
app.listen(PORT, () => console.log(`Site and API running at http://localhost:${PORT}`));
