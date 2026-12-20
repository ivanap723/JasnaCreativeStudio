// Admin area: login check, order list + status changes, product editing (with stock and photos).
// Everything here is behind a username/password (HTTP Basic auth built into the browser).
const express = require("express");
const crypto = require("crypto");
const db = require("../lib/db");
const { sendOrderStatusEmail } = require("../lib/email");
const { validateProduct, photosOf: productPhotos, addProductPhoto, removeProductPhoto, removeAllProductPhotos } = require("./products");
const { allAlbums, photosOf: galleryPhotos, addGalleryPhoto, removeGalleryPhoto, orderGalleryPhotos } = require("./gallery");
const { validateService, photosOf: servicePhotos, addServicePhoto, removeServicePhoto, removeService } = require("./services");
const { notifyRestocked } = require("../lib/restock");
const { sendCancellationEmail, sendBuyerPlaceRemovedEmail } = require("../lib/workshop-email");
const { refundCard } = require("./payment");
const { WORKSHOPS, addCustomWorkshop, updateWorkshop, saveWorkshopImage, photosOf, addWorkshopPhoto, removeWorkshopPhoto, currentRound, roundDate, takenPlaces, workshopStatus, releasePlaces } = require("./workshops");

// Order status flow. Cancelled and completed are final.
//   pending (Poručeno) <-> ready (Spremno) -> completed (Dostavljeno)
//   pending or ready     -> cancelled (Otkazano), which gives the stock back
const ALLOWED_STATUS_CHANGES = {
  pending: ["ready", "cancelled"],
  ready: ["pending", "completed", "cancelled"],
  completed: [],
  cancelled: [],
};

const {
  STUDIO_NAME, EMAIL_LOG_DEFAULT_DAYS, MAX_LENGTH, WORKSHOP_MIN_PHOTOS, WORKSHOP_MAX_PHOTOS,
  ADMIN_LOGIN_MAX_FAILS, ADMIN_LOGIN_BLOCK_MINUTES,
} = require("../lib/config");

// Wrong-password counter per IP address (kept in memory): { fails, blockedUntil }.
const loginFailures = new Map();

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest();
}

// Username is "admin"; the password is ADMIN_PASSWORD from .env. Without a password the admin stays locked.
function requireAdmin(req, res, next) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return res.status(503).send("Admin is locked: set ADMIN_PASSWORD in .env and restart the server.");

  const record = loginFailures.get(req.ip) || { fails: 0, blockedUntil: 0 };
  if (record.blockedUntil > Date.now()) {
    return res.status(429).send("Previše pogrešnih pokušaja. Pokušajte ponovo za nekoliko minuta.");
  }

  const [scheme, encoded] = (req.headers.authorization || "").split(" ");
  const [user, ...rest] = Buffer.from(encoded || "", "base64").toString().split(":");
  // Compare hashes in constant time, so response timing does not reveal the password.
  const ok = scheme === "Basic" && user === "admin" && crypto.timingSafeEqual(sha256(rest.join(":")), sha256(password));
  if (!ok) {
    // A request without any login is just the browser asking for the login box: it is not a wrong guess.
    if (req.headers.authorization) {
      record.fails += 1;
      if (record.fails >= ADMIN_LOGIN_MAX_FAILS) {
        record.fails = 0;
        record.blockedUntil = Date.now() + ADMIN_LOGIN_BLOCK_MINUTES * 60 * 1000;
      }
      loginFailures.set(req.ip, record);
    }
    res.set("WWW-Authenticate", 'Basic realm="' + STUDIO_NAME + ' admin"');
    return res.status(401).send("Login required");
  }
  loginFailures.delete(req.ip);
  next();
}

const router = express.Router();

// The admin pages and every /api/admin route need the login.
router.use(
  ["/pages/admin", "/api/admin"],
  requireAdmin
);

// Analiza podataka (read-only numbers); inside this router, so the login above applies.
router.use(require("./analytics"));

// GET /api/admin/orders -> all orders, newest first, each with its items (the cart) and total.
router.get("/api/admin/orders", (req, res) => {
  const itemsOf = db.prepare("SELECT name, price, quantity, workshop_id, cancelled FROM order_items WHERE order_id = ? ORDER BY id");
  // The people holding a workshop place in the order (each can be removed on its own).
  const peopleOf = db.prepare("SELECT id, workshop_id, name, email FROM workshop_signups WHERE order_id = ? AND status IN ('accepted', 'reserved') ORDER BY id");
  res.json(db.prepare("SELECT * FROM orders ORDER BY id DESC").all().map((order) => {
    const items = itemsOf.all(order.id);
    return { ...order, items, people: peopleOf.all(order.id), total: items.reduce((sum, item) => sum + item.price * item.quantity, 0) };
  }));
});

// PUT /api/admin/orders/12/status  { "status": "ready" }
router.put("/api/admin/orders/:id/status", async (req, res) => {
  const id = Number(req.params.id);
  const newStatus = req.body?.status;

  let movedBack = false;
  let alreadyTold = false;   // everything was already refunded one workshop place at a time (and the buyer e-mailed then)
  let refundNow = 0;         // euros given back by this cancellation (for the e-mail)
  let refundedBefore = 0;    // euros given back earlier, when single workshop places were removed
  db.exec("BEGIN IMMEDIATE");
  try {
    const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
    if (!order) {
      db.exec("ROLLBACK");
      return res.status(404).json({ error: "Porudžbina ne postoji." });
    }
    // A finished order with only workshop places can still be cancelled (to refund it and free the place).
    const allowed = order.delivery === "radionica" && order.status === "completed" ? ["cancelled"] : ALLOWED_STATUS_CHANGES[order.status] || [];
    if (!allowed.includes(newStatus)) {
      db.exec("ROLLBACK");
      return res.status(400).json({ error: "Ova promena statusa nije dozvoljena." });
    }

    // An order that is not paid yet cannot be prepared (it is cancelled by itself if the buyer does not pay in time).
    if (newStatus === "ready" && ["unpaid", "failed"].includes(order.payment_status)) {
      db.exec("ROLLBACK");
      return res.status(400).json({ error: "Porudžbina još nije plaćena." });
    }

    db.prepare("UPDATE orders SET status = ? WHERE id = ?").run(newStatus, id);
    movedBack = order.status === "ready" && newStatus === "pending";   // a correction: the buyer is not told

    if (newStatus === "cancelled") {
      releasePlaces(id);   // workshop places held or taken by the order are free again
      // Give back what the order used up (nothing happens for products that were deleted since, for workshop places, or for old color/base orders).
      const giveBack = db.prepare("UPDATE products SET quantity = quantity + ? WHERE id = ?");
      for (const item of db.prepare("SELECT product_id, quantity FROM order_items WHERE order_id = ?").all(id)) {
        giveBack.run(item.quantity, item.product_id);
      }
      // A paid order that is cancelled is refunded (with a real gateway, the refund request would be sent here).
      // Only what was not already given back: places removed one by one on the workshop board were refunded then.
      if (order.payment_status === "paid") {
        const total = db.prepare("SELECT COALESCE(SUM(price * quantity), 0) AS total FROM order_items WHERE order_id = ?").get(id).total;
        const remaining = Math.round((total - order.refunded_amount) * 100) / 100;
        refundNow = Math.max(remaining, 0);
        refundedBefore = order.refunded_amount;
        alreadyTold = remaining <= 0 && order.refunded_amount > 0;   // nothing new to tell: every place was refunded and e-mailed before
        try {
          if (remaining > 0) refundCard(order, remaining);
        } catch (err) {
          db.exec("ROLLBACK");
          return res.status(502).json({ error: `Povraćaj novca nije uspeo: ${err.message}. Porudžbina nije otkazana.` });
        }
        db.prepare("UPDATE orders SET payment_status = 'refunded', refunded_amount = ? WHERE id = ?").run(Math.max(total, order.refunded_amount), id);
      }
      else if (["unpaid", "failed"].includes(order.payment_status)) db.prepare("UPDATE orders SET payment_status = 'expired' WHERE id = ?").run(id);
    }
    db.exec("COMMIT");
    if (newStatus === "cancelled") notifyRestocked();   // the pieces are back: tell the people waiting for them
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  // Tell the buyer about the new status (not for a correction, and not when everything was already refunded and e-mailed place by place). The status is already saved; if the email fails we say so,
  // but the status stays changed. email is "sent", "mock" (pretend mode), "failed" or "none" (moved back, no email).
  let email;
  try {
    email = movedBack || alreadyTold ? "none" : await sendOrderStatusEmail({ ...db.prepare("SELECT * FROM orders WHERE id = ?").get(id), refund_now: refundNow, refunded_before: refundedBefore }, newStatus);
  } catch (err) {
    console.error(`Order #${id}: ${newStatus}-email not sent. ${err.message}`);
    email = "failed";
  }
  res.json({ id, status: newStatus, email });
});

// GET /api/admin/workshops -> every workshop with its places, its lane (active, full or finished) and the people who applied.
router.get("/api/admin/workshops", (req, res) => {
  const countTries = db.prepare("SELECT COUNT(*) AS n FROM workshop_signups WHERE workshop_id = ? AND round = ? AND status = 'full'");
  // The people who bought a place in the current round: paid ('accepted') and still being paid ('reserved').
  const signupsOf = db.prepare(
    "SELECT id, name, email, phone, status, order_id FROM workshop_signups WHERE workshop_id = ? AND round = ? AND status IN ('accepted', 'reserved') ORDER BY id"
  );
  res.json(Object.entries(WORKSHOPS).map(([id, workshop]) => ({
    id,
    title: workshop.title,
    price: workshop.price,
    location: workshop.location,
    description: workshop.description,
    places: workshop.places,
    taken: takenPlaces(id),
    full_tries: countTries.get(id, currentRound(id)).n,   // people who tried to apply when no places were left (this round)
    status: workshopStatus(id),
    signups: signupsOf.all(id, currentRound(id)),
    round: currentRound(id),
    date: roundDate(id, currentRound(id)),   // the date of the current round (YYYY-MM-DD) or null
    photos: photosOf(id).map((photo) => ({ id: photo.id, url: `/images/${photo.file}` })),
  })));
});

// PUT /api/admin/workshops/<id>/rounds/<round>/date  { "date": "2027-01-15" } (or "" to clear it)
// Sets the date of a round of the workshop (the board uses the current one).
router.put("/api/admin/workshops/:id/rounds/:round/date", (req, res) => {
  const id = req.params.id;
  if (!Object.hasOwn(WORKSHOPS, id)) return res.status(404).json({ error: "Radionica ne postoji." });
  const round = Number(req.params.round);
  if (!Number.isInteger(round) || round < 1 || round > currentRound(id)) return res.status(404).json({ error: "Termin ne postoji." });

  const date = String(req.body?.date ?? "").trim();
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date)) {
    return res.status(400).json({ error: "Datum nije ispravan." });
  }
  db.prepare("INSERT INTO workshop_rounds (workshop_id, round, event_date) VALUES (?, ?, ?) ON CONFLICT(workshop_id, round) DO UPDATE SET event_date = excluded.event_date")
    .run(id, round, date || null);
  res.json({ id, round, date: date || null });
});

// PUT /api/admin/workshops/image (a JPEG as the body) -> saves the picture of a new workshop and answers { image: "<file name>" }.
// The next request (POST /api/admin/workshops) names that file.
router.put("/api/admin/workshops/image", express.raw({ type: "image/jpeg", limit: "5mb" }), (req, res) => {
  const image = saveWorkshopImage(req.body);
  if (!image) return res.status(400).json({ error: "Slika mora biti JPEG." });
  res.json({ image });
});

// Reads and checks the text fields of a workshop (the same for adding and editing). Returns { fields } or { error }.
function readWorkshopFields(body) {
  const text = (value) => String(value ?? "").trim();
  const fields = {
    title: text(body?.title), location: text(body?.location), description: text(body?.description),
    places: Number(body?.places), price: Number(body?.price),
  };
  if (!fields.title || !fields.location || !fields.description) return { error: "Naziv, lokacija i opis su obavezni." };
  if (fields.title.length > MAX_LENGTH.workshopTitle) return { error: `Naziv može imati najviše ${MAX_LENGTH.workshopTitle} znakova.` };
  if (fields.location.length > MAX_LENGTH.workshopLocation) return { error: `Lokacija može imati najviše ${MAX_LENGTH.workshopLocation} znakova.` };
  if (fields.description.length > MAX_LENGTH.workshopDescription) return { error: `Opis može imati najviše ${MAX_LENGTH.workshopDescription} znakova.` };
  if (!Number.isInteger(fields.places) || fields.places < 1 || fields.places > 100) return { error: "Broj mesta mora biti ceo broj od 1 do 100." };
  if (!Number.isFinite(fields.price) || fields.price <= 0 || fields.price > 100000) return { error: "Cena mora biti veća od 0." };
  fields.price = Math.round(fields.price * 100) / 100;
  return { fields };
}

// POST /api/admin/workshops  { title, places, price, location, description, images: [<file names>] } -> adds a new workshop, as "Završena".
// All are required; at least WORKSHOP_MIN_PHOTOS pictures (each uploaded with PUT /api/admin/workshops/image first).
router.post("/api/admin/workshops", (req, res) => {
  const { fields, error } = readWorkshopFields(req.body);
  if (error) return res.status(400).json({ error });
  const images = Array.isArray(req.body?.images) ? req.body.images.map((name) => String(name ?? "").trim()) : [];
  if (images.length < WORKSHOP_MIN_PHOTOS) return res.status(400).json({ error: `Potrebno je najmanje ${WORKSHOP_MIN_PHOTOS} slike.` });
  if (images.length > WORKSHOP_MAX_PHOTOS || new Set(images).size !== images.length) return res.status(400).json({ error: `Najviše ${WORKSHOP_MAX_PHOTOS} različitih slika.` });

  const id = addCustomWorkshop({ ...fields, images });
  if (!id) return res.status(400).json({ error: "Slika nije pronađena. Dodajte je ponovo." });
  res.status(201).json({ id });
});

// PUT /api/admin/workshops/<id>  { title, places, price, location, description } -> "Izmeni": changes a workshop (any workshop).
// It stays in the column it is in; the places cannot go below the places already taken.
router.put("/api/admin/workshops/:id", (req, res) => {
  const id = req.params.id;
  if (!Object.hasOwn(WORKSHOPS, id)) return res.status(404).json({ error: "Radionica ne postoji." });
  const { fields, error } = readWorkshopFields(req.body);
  if (error) return res.status(400).json({ error });
  if (fields.places < takenPlaces(id)) return res.status(400).json({ error: `Broj mesta ne može biti manji od broja zauzetih mesta (${takenPlaces(id)}).` });
  updateWorkshop(id, fields);
  res.json({ id, status: workshopStatus(id) });
});

// POST /api/admin/workshops/<id>/photos  { image: "<uploaded file name>" } -> adds a picture to a workshop (any workshop).
router.post("/api/admin/workshops/:id/photos", (req, res) => {
  if (!Object.hasOwn(WORKSHOPS, req.params.id)) return res.status(404).json({ error: "Radionica ne postoji." });
  const error = addWorkshopPhoto(req.params.id, String(req.body?.image ?? "").trim());
  if (error) return res.status(400).json({ error });
  res.status(201).json({ photos: photosOf(req.params.id) });
});

// DELETE /api/admin/workshops/<id>/photos/<photo id> -> removes a picture (a workshop keeps at least WORKSHOP_MIN_PHOTOS).
router.delete("/api/admin/workshops/:id/photos/:photoId", (req, res) => {
  if (!Object.hasOwn(WORKSHOPS, req.params.id)) return res.status(404).json({ error: "Radionica ne postoji." });
  const result = removeWorkshopPhoto(req.params.id, Number(req.params.photoId));
  if (result) return res.status(result.status).json({ error: result.error });
  res.json({ photos: photosOf(req.params.id) });
});

// Removes ONE workshop place (she cancelled). Used by both admin pages (the workshop board and the order card), so they behave the same:
// the place is free again, the order line is marked cancelled, the price of that one place goes back to the card (only once: the total
// given back can never be more than what was paid) and she gets an e-mail. If it was the last line of the order, the order is cancelled too;
// if the order also holds products, it stays open.
class PlaceRemoveError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function cancelWorkshopPlace(signupId) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const signup = db.prepare("SELECT * FROM workshop_signups WHERE id = ? AND status IN ('accepted', 'reserved')").get(signupId);
    if (!signup || !Object.hasOwn(WORKSHOPS, signup.workshop_id)) throw new PlaceRemoveError("Prijava ne postoji ili je već otkazana.", 404);

    const order = signup.order_id ? db.prepare("SELECT * FROM orders WHERE id = ?").get(signup.order_id) : null;
    const item = order
      ? db.prepare("SELECT id, name, price, quantity FROM order_items WHERE order_id = ? AND workshop_id = ? AND cancelled = 0").get(order.id, signup.workshop_id)
      : null;

    // Paid by card: the price of this one place goes back to the card (nothing for pay-in-person orders).
    let refund = 0;
    if (order && item && order.payment_status === "paid") {
      const total = db.prepare("SELECT COALESCE(SUM(price * quantity), 0) AS total FROM order_items WHERE order_id = ?").get(order.id).total;
      refund = item.price;
      if (Math.round((order.refunded_amount + refund) * 100) > Math.round(total * 100)) {
        throw new PlaceRemoveError("Iznos za ovo mesto je već vraćen.", 409);
      }
      try {
        refundCard(order, refund);
      } catch (err) {
        throw new PlaceRemoveError(`Povraćaj novca nije uspeo: ${err.message}. Osoba nije uklonjena.`, 502);
      }
    }

    db.prepare("UPDATE workshop_signups SET status = 'cancelled' WHERE id = ?").run(signup.id);
    let orderCancelled = false;
    if (order && item) {
      if (item.quantity > 1) {
        // The line holds several people: one place leaves it and becomes its own crossed-out line (the order total stays the same).
        db.prepare("UPDATE order_items SET quantity = quantity - 1 WHERE id = ?").run(item.id);
        db.prepare("INSERT INTO order_items (order_id, product_id, workshop_id, name, price, quantity, cancelled) VALUES (?, NULL, ?, ?, ?, 1, 1)")
          .run(order.id, signup.workshop_id, item.name, item.price);
      } else {
        db.prepare("UPDATE order_items SET cancelled = 1 WHERE id = ?").run(item.id);
      }
      if (refund > 0) db.prepare("UPDATE orders SET refunded_amount = refunded_amount + ? WHERE id = ?").run(refund, order.id);
      // No line left (a workshop-only order): there is nothing more to deliver, so the order is cancelled.
      const left = db.prepare("SELECT COUNT(*) AS n FROM order_items WHERE order_id = ? AND cancelled = 0").get(order.id).n;
      if (left === 0 && order.status !== "cancelled") {
        const payment = order.payment_status === "paid" ? "refunded" : ["unpaid", "failed"].includes(order.payment_status) ? "expired" : order.payment_status;
        db.prepare("UPDATE orders SET status = 'cancelled', payment_status = ? WHERE id = ?").run(payment, order.id);
        orderCancelled = true;
      }
    }
    db.exec("COMMIT");
    return { signup, refund, orderCancelled, order };
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// Does the removal for an admin request and sends the e-mail to the person. Answers with the places left of the workshop.
function removePlaceAndAnswer(res, signupId) {
  let result;
  try {
    result = cancelWorkshopPlace(signupId);
  } catch (err) {
    if (err instanceof PlaceRemoveError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
  const { signup, refund, orderCancelled, order } = result;
  sendCancellationEmail({ workshopId: signup.workshop_id, workshop: WORKSHOPS[signup.workshop_id], person: signup, refund })
    .catch((err) => console.error(`Signup #${signup.id}: e-mail not sent. ${err.message}`));
  // The card owner (the buyer) hears about the refund too, unless they are the removed person (that e-mail already says it).
  if (refund > 0 && order && order.buyer_email.toLowerCase() !== String(signup.email).toLowerCase()) {
    sendBuyerPlaceRemovedEmail({
      workshopId: signup.workshop_id, workshop: WORKSHOPS[signup.workshop_id], person: signup, refund,
      buyer: { name: order.buyer_name, email: order.buyer_email, orderId: order.id },
    }).catch((err) => console.error(`Signup #${signup.id}: buyer e-mail not sent. ${err.message}`));
  }
  notifyRestocked();   // a place is free again: tell the people waiting for this workshop
  res.json({ id: signup.id, refund, order_cancelled: orderCancelled, taken: takenPlaces(signup.workshop_id), status: workshopStatus(signup.workshop_id) });
}

// DELETE /api/admin/workshops/signups/<signup id> -> from the workshop board: removes one person from the list of applied people.
router.delete("/api/admin/workshops/signups/:signupId", (req, res) => {
  // A finished workshop keeps its list of people as it was.
  const signup = db.prepare("SELECT workshop_id FROM workshop_signups WHERE id = ?").get(Number(req.params.signupId));
  if (signup && Object.hasOwn(WORKSHOPS, signup.workshop_id) && workshopStatus(signup.workshop_id) === "finished") {
    return res.status(409).json({ error: "Radionica je završena, osobe se više ne mogu uklanjati sa liste." });
  }
  removePlaceAndAnswer(res, Number(req.params.signupId));
});

// DELETE /api/admin/orders/<order id>/workshops/<workshop id> -> from the order card: removes the workshop place held by that order.
router.delete("/api/admin/orders/:id/workshops/:workshopId", (req, res) => {
  const signup = db.prepare("SELECT id FROM workshop_signups WHERE order_id = ? AND workshop_id = ? AND status IN ('accepted', 'reserved')")
    .get(Number(req.params.id), req.params.workshopId);
  if (!signup) return res.status(404).json({ error: "Prijava ne postoji ili je već otkazana." });
  removePlaceAndAnswer(res, signup.id);
});

// PUT /api/admin/workshops/napravi-ikebanu/status  { "status": "finished" }  or  { "status": "active" }
// finished: you mark the workshop as done (it takes no more signups).
// active: you reopen a finished one: a new round starts and the places count from 0 again.
router.put("/api/admin/workshops/:id/status", (req, res) => {
  const id = req.params.id;
  const newStatus = req.body?.status;
  if (!Object.hasOwn(WORKSHOPS, id)) return res.status(404).json({ error: "Radionica ne postoji." });

  const current = workshopStatus(id);
  const allowed = newStatus === "finished" ? current !== "finished" : newStatus === "active" && current === "finished";
  if (!allowed) return res.status(400).json({ error: "Ova promena statusa nije dozvoljena." });

  // Reopening starts a new round, and its date is required (and so are the pictures of the workshop).
  const date = String(req.body?.date ?? "").trim();
  if (newStatus === "active") {
    if (photosOf(id).length < WORKSHOP_MIN_PHOTOS) return res.status(400).json({ error: `Dodajte najmanje ${WORKSHOP_MIN_PHOTOS} slike radionici pre nego što je vratite u aktivne.` });
    if (!date) return res.status(400).json({ error: "Upišite novi datum radionice pre nego što je vratite u aktivne." });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
      return res.status(400).json({ error: "Datum nije ispravan." });
    }
  }

  if (newStatus === "finished") {
    db.prepare(
      "INSERT INTO workshop_state (workshop_id, finished) VALUES (?, 1) ON CONFLICT(workshop_id) DO UPDATE SET finished = 1"
    ).run(id);
  } else {
    db.prepare("UPDATE workshop_state SET finished = 0, round = round + 1 WHERE workshop_id = ?").run(id);
    db.prepare("INSERT INTO workshop_rounds (workshop_id, round, event_date) VALUES (?, ?, ?) ON CONFLICT(workshop_id, round) DO UPDATE SET event_date = excluded.event_date")
      .run(id, currentRound(id), date);
  }
  if (newStatus === "active") notifyRestocked();   // reopened: tell the people waiting for this workshop
  res.json({ id, status: workshopStatus(id) });
});

// GET /api/admin/emails?days=30&scope=orders -> the email log, newest first. Nothing is ever deleted.
// days: how far back to look (default 30); "all" shows everything.
// scope: "orders" (order e-mails), "workshops" (workshop e-mails), "inquiries" (messages from the contact form);
// without it, all e-mails.
router.get("/api/admin/emails", (req, res) => {
  const days = req.query.days === "all" ? null : Math.max(parseInt(req.query.days, 10) || EMAIL_LOG_DEFAULT_DAYS, 1);
  const scopes = {
    orders: " AND workshop_id IS NULL AND kind != 'owner_contact_message'",
    workshops: " AND workshop_id IS NOT NULL",
    inquiries: " AND kind = 'owner_contact_message'",
  };
  const scope = scopes[req.query.scope] || "";
  const since = days ? "datetime('now', ?)" : "'0000-01-01'";   // "all": from the very beginning
  res.json(
    db.prepare(`SELECT * FROM emails WHERE created_at >= ${since}${scope} ORDER BY id DESC`).all(...(days ? [`-${days} days`] : []))
  );
});

// GET /api/admin/products -> all products, also hidden ones, with their quantity.
router.get("/api/admin/products", (req, res) => {
  const rows = db.prepare("SELECT id, name, price, dimensions, description, visible, quantity FROM products ORDER BY id").all();
  res.json(rows.map((r) => ({ ...r, visible: r.visible === 1, photos: productPhotos(r.id).map(({ id, url }) => ({ id, url })) })));
});

// POST /api/admin/products  { name, price, dimensions, description, quantity, visible } -> a new product
router.post("/api/admin/products", (req, res) => {
  const { error, product } = validateProduct(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const result = db.prepare("INSERT INTO products (name, price, dimensions, description, quantity, visible) VALUES (?, ?, ?, ?, ?, ?)")
    .run(product.name, product.price, product.dimensions, product.description, product.quantity, product.visible);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

// PUT /api/admin/products/3  { name, price, dimensions, description, quantity, visible }
router.put("/api/admin/products/:id", (req, res) => {
  const { error, product } = validateProduct(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const result = db.prepare("UPDATE products SET name = ?, price = ?, dimensions = ?, description = ?, quantity = ?, visible = ? WHERE id = ?")
    .run(product.name, product.price, product.dimensions, product.description, product.quantity, product.visible, Number(req.params.id));
  if (result.changes === 0) return res.status(404).json({ error: "Proizvod ne postoji." });
  notifyRestocked();   // back in stock (or made visible again): tell the people waiting for it
  res.json({ id: Number(req.params.id) });
});

// DELETE /api/admin/products/3 -> removes the product and its pictures (old orders keep the product name).
router.delete("/api/admin/products/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare("SELECT 1 FROM products WHERE id = ?").get(id)) return res.status(404).json({ error: "Proizvod ne postoji." });
  db.prepare("DELETE FROM products WHERE id = ?").run(id);
  removeAllProductPhotos(id);
  res.json({ id });
});

// POST /api/admin/products/3/photos  (the body is the JPEG file itself) -> adds a picture, answers { photo: { id, url } }.
router.post("/api/admin/products/:id/photos", express.raw({ type: "image/jpeg", limit: "5mb" }), (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare("SELECT 1 FROM products WHERE id = ?").get(id)) return res.status(404).json({ error: "Proizvod ne postoji." });
  const { error, status, photo } = addProductPhoto(id, req.body);
  if (error) return res.status(status).json({ error });
  res.status(201).json({ photo });
});

// DELETE /api/admin/products/3/photos/7 -> removes one picture.
router.delete("/api/admin/products/:id/photos/:photoId", (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare("SELECT 1 FROM products WHERE id = ?").get(id)) return res.status(404).json({ error: "Proizvod ne postoji." });
  const failure = removeProductPhoto(id, Number(req.params.photoId));
  if (failure) return res.status(failure.status).json({ error: failure.error });
  res.json({ id });
});

// ---- Services (admin page "Usluge") ----

// GET /api/admin/services -> all services, also hidden ones, with their pictures.
router.get("/api/admin/services", (req, res) => {
  const rows = db.prepare("SELECT id, title, summary, details, visible FROM services ORDER BY id").all();
  res.json(rows.map((r) => ({ ...r, visible: r.visible === 1, photos: servicePhotos(r.id) })));
});

// POST /api/admin/services  { title, summary, details, visible } -> a new service (it is shown only with at least one picture)
router.post("/api/admin/services", (req, res) => {
  const { error, service } = validateService(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const result = db.prepare("INSERT INTO services (title, summary, details, visible) VALUES (?, ?, ?, 0)").run(service.title, service.summary, service.details);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

// PUT /api/admin/services/3  { title, summary, details, visible }
router.put("/api/admin/services/:id", (req, res) => {
  const id = Number(req.params.id);
  const { error, service } = validateService(req.body ?? {});
  if (error) return res.status(400).json({ error });
  if (service.visible && servicePhotos(id).length === 0) return res.status(409).json({ error: "Dodajte bar jednu sliku pre nego što usluga bude prikazana na sajtu." });
  const result = db.prepare("UPDATE services SET title = ?, summary = ?, details = ?, visible = ? WHERE id = ?")
    .run(service.title, service.summary, service.details, service.visible, id);
  if (result.changes === 0) return res.status(404).json({ error: "Usluga ne postoji." });
  res.json({ id });
});

// DELETE /api/admin/services/3 -> removes the service and its uploaded pictures.
router.delete("/api/admin/services/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare("SELECT 1 FROM services WHERE id = ?").get(id)) return res.status(404).json({ error: "Usluga ne postoji." });
  removeService(id);
  res.json({ id });
});

// POST /api/admin/services/3/photos  (the body is the JPEG file itself) -> adds a picture, answers { photo: { id, url } }.
router.post("/api/admin/services/:id/photos", express.raw({ type: "image/jpeg", limit: "5mb" }), (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare("SELECT 1 FROM services WHERE id = ?").get(id)) return res.status(404).json({ error: "Usluga ne postoji." });
  const { error, status, photo } = addServicePhoto(id, req.body);
  if (error) return res.status(status).json({ error });
  res.status(201).json({ photo });
});

// DELETE /api/admin/services/3/photos/7 -> removes a picture. A shown service keeps at least one.
router.delete("/api/admin/services/:id/photos/:photoId", (req, res) => {
  const id = Number(req.params.id);
  const service = db.prepare("SELECT visible FROM services WHERE id = ?").get(id);
  if (!service) return res.status(404).json({ error: "Usluga ne postoji." });
  if (service.visible === 1 && servicePhotos(id).length <= 1) return res.status(409).json({ error: "Prikazana usluga mora imati bar jednu sliku. Prvo je sakrijte." });
  const failure = removeServicePhoto(id, Number(req.params.photoId));
  if (failure) return res.status(failure.status).json({ error: failure.error });
  res.json({ id });
});

// ---- Gallery (admin page "Galerija") ----

// GET /api/admin/gallery -> all albums with their photos.
router.get("/api/admin/gallery", (req, res) => {
  res.json(allAlbums());
});

// POST /api/admin/gallery/2/photos  (the body is the JPEG file itself) -> adds a photo to the album, answers { photo: { id, url } }.
router.post("/api/admin/gallery/:id/photos", express.raw({ type: "image/jpeg", limit: "5mb" }), (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare("SELECT 1 FROM gallery_albums WHERE id = ?").get(id)) return res.status(404).json({ error: "Album ne postoji." });
  const { error, status, photo } = addGalleryPhoto(id, req.body);
  if (error) return res.status(status).json({ error });
  res.status(201).json({ photo });
});

// PUT /api/admin/gallery/2/order  { ids: [photo ids in the new order] }
router.put("/api/admin/gallery/:id/order", (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare("SELECT 1 FROM gallery_albums WHERE id = ?").get(id)) return res.status(404).json({ error: "Album ne postoji." });
  const failure = orderGalleryPhotos(id, (req.body ?? {}).ids);
  if (failure) return res.status(failure.status).json({ error: failure.error });
  res.json({ photos: galleryPhotos(id) });
});

// DELETE /api/admin/gallery/2/photos/7 -> takes a photo out of the album.
router.delete("/api/admin/gallery/:id/photos/:photoId", (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare("SELECT 1 FROM gallery_albums WHERE id = ?").get(id)) return res.status(404).json({ error: "Album ne postoji." });
  const failure = removeGalleryPhoto(id, Number(req.params.photoId));
  if (failure) return res.status(failure.status).json({ error: failure.error });
  res.json({ id });
});

module.exports = router;
