// Online payment. TEST MODE: the "gateway" here is a fake one, so nothing is really charged.
// It is built like a real gateway: the order is saved as 'unpaid', the buyer is sent to a payment page,
// the card is "charged", and only then the order counts as paid (and the e-mails are sent).
// To use a real provider later, replace createPayment() and chargeCard() below; the rest stays.
//
// Payment status of an order (column orders.payment_status):
//   unpaid -> paid -> refunded (the order was cancelled after payment)
//   unpaid -> failed (card declined, the buyer may try again) -> paid
//   unpaid or failed -> expired (not paid within PAYMENT_TIMEOUT_MINUTES: the order is cancelled, stock given back)
//   none: old orders from before online payment existed
const crypto = require("crypto");
const express = require("express");
const db = require("../lib/db");
const { sendOrderEmail, sendOrderStatusEmail } = require("../lib/email");
const { WORKSHOPS, roundDate, takenPlaces, confirmPlaces, releasePlaces } = require("./workshops");
const { notifyRestocked } = require("../lib/restock");
const { sendWorkshopEmails } = require("../lib/workshop-email");
const { roundMoney } = require("../lib/money");
const { PAYMENT_TIMEOUT_MINUTES, PAYMENT_CHECK_SECONDS, PAYMENT_MAX_ATTEMPTS } = require("../lib/config");

// The only cards the fake gateway knows (same idea as the test cards of real providers).
const TEST_CARDS = { approved: "4242424242424242", declined: "4000000000000002" };

// Failed attempts (wrong or declined card) per payment reference, kept in memory (a restart clears them).
const failedAttempts = new Map();

// Starts a payment for a new order. Returns the secret reference (saved with the order) and the page the buyer is sent to.
function createPayment() {
  const reference = crypto.randomBytes(16).toString("hex");
  return { reference, url: `/pages/shop/pay-test.html?ref=${reference}` };
}

// "Charges" the card. Returns "approved" or "declined"; throws an Error with a Serbian message for invalid input.
function chargeCard({ card, expiry, cvc }) {
  const number = String(card ?? "").replace(/\s/g, "");
  if (!/^\d{16}$/.test(number)) throw new Error("Broj kartice mora imati 16 cifara.");
  const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(String(expiry ?? "").trim());
  if (!match) throw new Error("Datum isteka upišite kao MM/GG, na primer 12/30.");
  const now = new Date();
  if (2000 + Number(match[2]) < now.getFullYear() || (2000 + Number(match[2]) === now.getFullYear() && Number(match[1]) < now.getMonth() + 1)) {
    throw new Error("Kartica je istekla.");
  }
  if (!/^\d{3}$/.test(String(cvc ?? ""))) throw new Error("CVC mora imati 3 cifre.");

  if (number === TEST_CARDS.approved) return "approved";
  if (number === TEST_CARDS.declined) return "declined";
  throw new Error("Ovo je probno plaćanje: koristite jednu od probnih kartica sa ove strane.");
}

// Gives money back to the card of a paid order. TEST MODE: the fake gateway has nothing to call, so this only
// returns. With a real provider, call its refund API here (it must throw when the refund fails).
function refundCard(order, amount) {
  return { order_id: order.id, amount };
}

// An order row plus its items and total (the shape the e-mails expect).
function withItems(order) {
  const items = db.prepare("SELECT name, price, quantity, workshop_id FROM order_items WHERE order_id = ? ORDER BY id").all(order.id);
  const total = roundMoney(items.reduce((sum, item) => sum + item.price * item.quantity, 0));
  return { ...order, items, total };
}

// Seconds the buyer still has to pay (0 when the time is up).
function secondsLeft(order) {
  const deadline = new Date(order.created_at.replace(" ", "T") + "Z").getTime() + PAYMENT_TIMEOUT_MINUTES * 60 * 1000;
  return Math.max(0, Math.round((deadline - Date.now()) / 1000));
}

// Cancels every order that was not paid in time and gives its stock back. Safe to call at any moment.
function expireUnpaidOrders() {
  const cutoff = new Date(Date.now() - PAYMENT_TIMEOUT_MINUTES * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");   // same format as created_at
  let expired;
  db.exec("BEGIN IMMEDIATE");
  try {
    expired = db.prepare(
      "SELECT * FROM orders WHERE status = 'pending' AND payment_status IN ('unpaid', 'failed') AND created_at <= ?"
    ).all(cutoff);
    const cancel = db.prepare("UPDATE orders SET status = 'cancelled', payment_status = 'expired' WHERE id = ?");
    const giveBack = db.prepare("UPDATE products SET quantity = quantity + ? WHERE id = ?");
    const itemsOf = db.prepare("SELECT product_id, quantity FROM order_items WHERE order_id = ?");
    for (const order of expired) {
      cancel.run(order.id);
      releasePlaces(order.id);   // workshop places held by the order are free again
      for (const item of itemsOf.all(order.id)) giveBack.run(item.quantity, item.product_id);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  if (expired.length) notifyRestocked();   // the pieces are back: tell the people waiting for them
  // Tell the buyers (the e-mail says the payment did not arrive in time).
  for (const order of expired) {
    failedAttempts.delete(order.payment_reference);
    sendOrderStatusEmail({ ...order, payment_status: "expired" }, "cancelled")
      .catch((err) => console.error(`Order #${order.id}: buyer email not sent. ${err.message}`));
  }
}

// Checks for unpaid orders now and then. Started by server/server.js.
function startExpiryCheck() {
  const check = () => { try { expireUnpaidOrders(); } catch (err) { console.error(`Payment expiry check failed: ${err.message}`); } };
  check();
  setInterval(check, PAYMENT_CHECK_SECONDS * 1000);
}

// After a successful payment (or when a pay-on-delivery order is placed): the owner and buyer e-mails.
function sendPaidEmails(orderId) {
  const order = withItems(db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId));
  const signups = db.prepare("SELECT workshop_id, round, name, email, phone FROM workshop_signups WHERE order_id = ? AND status = 'accepted' ORDER BY id").all(order.id);
  const workshopIds = [...new Set(signups.map((signup) => signup.workshop_id))];
  order.participants = signups;   // everyone who applied, listed in both order e-mails
  order.workshopDates = Object.fromEntries(workshopIds.map((id) => [id, roundDate(id, signups.find((s) => s.workshop_id === id).round)]));   // the date of each workshop, for the e-mails
  order.workshopFill = workshopIds.map((id) => `${takenPlaces(id)} / ${WORKSHOPS[id].places}`).join(", ");
  // ONE e-mail to the owner for the whole order (products, workshop and every person with all their details)
  // and ONE to the buyer (also lists everyone who applied).
  sendOrderEmail(order, order.id).catch((err) => console.error(`Order #${order.id}: email not sent. ${err.message}`));
  sendOrderStatusEmail(order, "pending").catch((err) => console.error(`Order #${order.id}: buyer email not sent. ${err.message}`));
  // Each person who applied also gets their own workshop e-mail (the buyer already has the order e-mail above).
  for (const workshopId of workshopIds) {
    sendWorkshopEmails({
      workshopId, workshop: WORKSHOPS[workshopId],
      people: signups.filter((signup) => signup.workshop_id === workshopId && signup.email.toLowerCase() !== order.buyer_email.toLowerCase()),
      allPeople: signups.filter((signup) => signup.workshop_id === workshopId),
      payOnSite: order.payment_status === "cod",
      date: order.workshopDates[workshopId],
    }).catch((err) => console.error(`Workshop ${workshopId}: e-mails failed. ${err.message}`));
  }
}

const router = express.Router();

// Payment answers must never be stored by the browser or a proxy.
router.use("/api/payments", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// GET /api/payments/<reference> -> what the payment page shows.
router.get("/api/payments/:reference", (req, res) => {
  expireUnpaidOrders();
  const row = db.prepare("SELECT * FROM orders WHERE payment_reference = ?").get(req.params.reference);
  if (!row) return res.status(404).json({ error: "Plaćanje ne postoji." });
  const order = withItems(row);
  res.json({ order_id: order.id, total: order.total, payment_status: order.payment_status, seconds_left: secondsLeft(order) });
});

// POST /api/payments/<reference>/cancel -> the buyer gave up on paying (picked the wrong payment option, wants to change the cart):
// the unpaid order is cancelled and its stock and workshop places are given back at once. A paid order cannot be cancelled here.
router.post("/api/payments/:reference/cancel", (req, res) => {
  expireUnpaidOrders();
  db.exec("BEGIN IMMEDIATE");
  try {
    const order = db.prepare("SELECT * FROM orders WHERE payment_reference = ?").get(req.params.reference);
    if (!order) {
      db.exec("ROLLBACK");
      return res.status(404).json({ error: "Plaćanje ne postoji." });
    }
    if (order.status !== "pending" || !["unpaid", "failed"].includes(order.payment_status)) {
      db.exec("ROLLBACK");
      return res.status(409).json({ error: "Ova porudžbina se više ne može otkazati ovde." });
    }
    db.prepare("UPDATE orders SET status = 'cancelled', payment_status = 'expired' WHERE id = ?").run(order.id);
    releasePlaces(order.id);
    const giveBack = db.prepare("UPDATE products SET quantity = quantity + ? WHERE id = ?");
    for (const item of db.prepare("SELECT product_id, quantity FROM order_items WHERE order_id = ?").all(order.id)) giveBack.run(item.quantity, item.product_id);
    db.exec("COMMIT");
    failedAttempts.delete(req.params.reference);
    notifyRestocked();
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  res.json({ ok: true });
});

// POST /api/payments/<reference>/pay  { card, expiry, cvc } -> charges the card (fake) and marks the order paid.
router.post("/api/payments/:reference/pay", (req, res) => {
  expireUnpaidOrders();   // an order whose time ran out is cancelled first, so it can no longer be paid

  const known = db.prepare("SELECT id FROM orders WHERE payment_reference = ?").get(req.params.reference);
  if (!known) return res.status(404).json({ error: "Plaćanje ne postoji." });

  // Too many wrong cards: the payment stays locked until the order expires.
  const tries = failedAttempts.get(req.params.reference) || 0;
  if (tries >= PAYMENT_MAX_ATTEMPTS) {
    return res.status(429).json({ error: "Previše neuspelih pokušaja. Plaćanje je zaključano, porudžbina će biti otkazana." });
  }

  let outcome;
  try {
    outcome = chargeCard(req.body ?? {});
  } catch (err) {
    failedAttempts.set(req.params.reference, tries + 1);
    return res.status(400).json({ error: err.message });
  }

  db.exec("BEGIN IMMEDIATE");
  let order;
  try {
    order = db.prepare("SELECT * FROM orders WHERE payment_reference = ?").get(req.params.reference);
    if (!order) {
      db.exec("ROLLBACK");
      return res.status(404).json({ error: "Plaćanje ne postoji." });
    }
    if (order.payment_status === "paid") {
      db.exec("ROLLBACK");
      return res.status(409).json({ error: "Porudžbina je već plaćena." });
    }
    if (order.status === "cancelled" || !["unpaid", "failed"].includes(order.payment_status)) {
      db.exec("ROLLBACK");
      return res.status(410).json({ error: "Vreme za plaćanje je isteklo i porudžbina je otkazana." });
    }
    if (outcome === "approved") {
      db.prepare("UPDATE orders SET payment_status = 'paid', paid_at = CURRENT_TIMESTAMP WHERE id = ?").run(order.id);
      confirmPlaces(order.id);   // held workshop places become real signups
      // An order with only workshop places has nothing to prepare or deliver: it is finished once paid.
      if (order.delivery === "radionica") db.prepare("UPDATE orders SET status = 'completed' WHERE id = ?").run(order.id);
    } else {
      db.prepare("UPDATE orders SET payment_status = 'failed' WHERE id = ?").run(order.id);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  if (outcome === "declined") {
    failedAttempts.set(req.params.reference, tries + 1);
    return res.status(402).json({ error: "Kartica je odbijena. Pokušajte drugu karticu." });
  }
  failedAttempts.delete(req.params.reference);
  sendPaidEmails(order.id);
  res.json({ payment_status: "paid" });
});

module.exports = { router, refundCard, sendPaidEmails, createPayment, startExpiryCheck };
