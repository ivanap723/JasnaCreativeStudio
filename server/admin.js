// Admin area: login check, order list + status changes, product editing (with stock and photos).
// Everything here is behind a username/password (HTTP Basic auth built into the browser).
const express = require("express");
const crypto = require("crypto");
const db = require("./db");
const { sendOrderStatusEmail } = require("./email");
const { validateProduct, deleteImageFile, saveImageFile } = require("./products");
const { notifyRestocked } = require("./restock");
const { sendCancellationEmail } = require("./workshop-email");
const { refundCard } = require("./payment");
const { WORKSHOPS, currentRound, roundDate, takenPlaces, workshopStatus, releasePlaces } = require("./workshops");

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
  STUDIO_NAME, EMAIL_LOG_DEFAULT_DAYS,
  ADMIN_LOGIN_MAX_FAILS, ADMIN_LOGIN_BLOCK_MINUTES,
} = require("./config");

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
  ["/pages/admin-orders.html", "/pages/admin-workshops.html", "/pages/admin-products.html", "/pages/admin-emails.html", "/pages/admin-workshop-emails.html", "/pages/admin-inquiry-emails.html", "/pages/admin-analytics.html", "/api/admin"],
  requireAdmin
);

// Analiza podataka (read-only numbers); inside this router, so the login above applies.
router.use(require("./analytics"));

// GET /api/admin/orders -> all orders, newest first, each with its items (the cart) and total.
router.get("/api/admin/orders", (req, res) => {
  const itemsOf = db.prepare("SELECT name, price, quantity, workshop_id, cancelled FROM order_items WHERE order_id = ? ORDER BY id");
  res.json(db.prepare("SELECT * FROM orders ORDER BY id DESC").all().map((order) => {
    const items = itemsOf.all(order.id);
    return { ...order, items, total: items.reduce((sum, item) => sum + item.price * item.quantity, 0) };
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
    places: workshop.places,
    taken: takenPlaces(id),
    full_tries: countTries.get(id, currentRound(id)).n,   // people who tried to apply when no places were left (this round)
    status: workshopStatus(id),
    signups: signupsOf.all(id, currentRound(id)),
    round: currentRound(id),
    date: roundDate(id, currentRound(id)),   // the date of the current round (YYYY-MM-DD) or null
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
      ? db.prepare("SELECT id, price FROM order_items WHERE order_id = ? AND workshop_id = ? AND cancelled = 0").get(order.id, signup.workshop_id)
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
      db.prepare("UPDATE order_items SET cancelled = 1 WHERE id = ?").run(item.id);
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
    return { signup, refund, orderCancelled };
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
  const { signup, refund, orderCancelled } = result;
  sendCancellationEmail({ workshopId: signup.workshop_id, workshop: WORKSHOPS[signup.workshop_id], person: signup, refund })
    .catch((err) => console.error(`Signup #${signup.id}: e-mail not sent. ${err.message}`));
  notifyRestocked();   // a place is free again: tell the people waiting for this workshop
  res.json({ id: signup.id, refund, order_cancelled: orderCancelled, taken: takenPlaces(signup.workshop_id), status: workshopStatus(signup.workshop_id) });
}

// DELETE /api/admin/workshops/signups/<signup id> -> from the workshop board: removes one person from the list of applied people.
router.delete("/api/admin/workshops/signups/:signupId", (req, res) => {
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

  if (newStatus === "finished") {
    db.prepare(
      "INSERT INTO workshop_state (workshop_id, finished) VALUES (?, 1) ON CONFLICT(workshop_id) DO UPDATE SET finished = 1"
    ).run(id);
  } else {
    db.prepare("UPDATE workshop_state SET finished = 0, round = round + 1 WHERE workshop_id = ?").run(id);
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
  const rows = db.prepare("SELECT id, name, price, description, image, visible, quantity FROM products ORDER BY id").all();
  res.json(rows.map((r) => ({ ...r, visible: r.visible === 1 })));
});

// POST /api/admin/products  { name, price, description, quantity, visible } -> a new product
router.post("/api/admin/products", (req, res) => {
  const { error, product } = validateProduct(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const result = db.prepare("INSERT INTO products (name, price, description, quantity, visible) VALUES (?, ?, ?, ?, ?)")
    .run(product.name, product.price, product.description, product.quantity, product.visible);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

// PUT /api/admin/products/3  { name, price, description, quantity, visible }
router.put("/api/admin/products/:id", (req, res) => {
  const { error, product } = validateProduct(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const result = db.prepare("UPDATE products SET name = ?, price = ?, description = ?, quantity = ?, visible = ? WHERE id = ?")
    .run(product.name, product.price, product.description, product.quantity, product.visible, Number(req.params.id));
  if (result.changes === 0) return res.status(404).json({ error: "Proizvod ne postoji." });
  notifyRestocked();   // back in stock (or made visible again): tell the people waiting for it
  res.json({ id: Number(req.params.id) });
});

// DELETE /api/admin/products/3 -> removes the product and its photo (old orders keep the product name).
router.delete("/api/admin/products/:id", (req, res) => {
  const id = Number(req.params.id);
  const product = db.prepare("SELECT image FROM products WHERE id = ?").get(id);
  if (!product) return res.status(404).json({ error: "Proizvod ne postoji." });
  db.prepare("DELETE FROM products WHERE id = ?").run(id);
  deleteImageFile(product.image);
  res.json({ id });
});

// PUT /api/admin/products/3/image  (the body is the JPEG file itself) -> replaces the photo.
router.put("/api/admin/products/:id/image", express.raw({ type: "image/jpeg", limit: "5mb" }), (req, res) => {
  const id = Number(req.params.id);
  const product = db.prepare("SELECT image FROM products WHERE id = ?").get(id);
  if (!product) return res.status(404).json({ error: "Proizvod ne postoji." });
  const fileName = saveImageFile(id, req.body);
  if (!fileName) return res.status(400).json({ error: "Slika mora biti JPEG." });
  db.prepare("UPDATE products SET image = ? WHERE id = ?").run(fileName, id);
  deleteImageFile(product.image);
  res.json({ id, image: fileName });
});

// DELETE /api/admin/products/3/image -> removes the photo only.
router.delete("/api/admin/products/:id/image", (req, res) => {
  const id = Number(req.params.id);
  const product = db.prepare("SELECT image FROM products WHERE id = ?").get(id);
  if (!product) return res.status(404).json({ error: "Proizvod ne postoji." });
  db.prepare("UPDATE products SET image = NULL WHERE id = ?").run(id);
  deleteImageFile(product.image);
  res.json({ id });
});

module.exports = router;
