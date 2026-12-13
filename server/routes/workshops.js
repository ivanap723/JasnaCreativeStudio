// Workshops: their data (title, fee, places) and the places taken. A place is bought through the cart like a product:
// the order holds the place while it is being paid (reservePlace), payment confirms it, cancelling or not paying frees it.
// The e-mails for a paid place are sent from server/routes/payment.js (see server/lib/workshop-email.js).
const express = require("express");
const db = require("../lib/db");
const { cleanText, EMAIL_PATTERN } = require("../lib/validation");
const { isOverNotifyLimit } = require("../lib/notify-limit");
const { MAX_LENGTH } = require("../lib/config");

// Workshops open for signup. The id is stored with every signup and e-mail log entry; never change an id
// that already has signups. The title, fee (price, in euros), places and picture (a file in images/gallery/, shown in the cart suggestions) are the only copy: the workshop pages and the cart load them from the server.
const WORKSHOPS = {
  "novogodisnja-ikebana": { title: "Napravi svoju novogodišnju ikebanu!", price: 25, places: 6, image: "new-year/4.jpg" },
};

const router = express.Router();

// A name in one form, so "Ana Petrović" and " ana  petrovic " count as the same name.
function sameNameKey(name) {
  return name.toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "").split(/\s+/).filter(Boolean).join(" ");
}

// Which round the workshop is in. Reopening a finished workshop starts a new round, so the places start from 0 again
// (earlier signups stay in the database but no longer count).
function currentRound(workshopId) {
  const state = db.prepare("SELECT round FROM workshop_state WHERE workshop_id = ?").get(workshopId);
  return state ? state.round : 1;
}

// How many places are taken in the current round: paid ones plus the ones held for an order that is being paid.
function takenPlaces(workshopId) {
  return db.prepare("SELECT COUNT(*) AS n FROM workshop_signups WHERE workshop_id = ? AND round = ? AND status IN ('accepted', 'reserved')")
    .get(workshopId, currentRound(workshopId)).n;
}

// Where a workshop is on the admin board: "finished" (you marked it), "full" (all places taken; automatic) or "active".
function workshopStatus(workshopId) {
  const state = db.prepare("SELECT finished FROM workshop_state WHERE workshop_id = ?").get(workshopId);
  if (state && state.finished === 1) return "finished";
  return takenPlaces(workshopId) >= WORKSHOPS[workshopId].places ? "full" : "active";
}

// The date ("YYYY-MM-DD") of one round of a workshop, or null when none was set.
function roundDate(workshopId, round) {
  const row = db.prepare("SELECT event_date FROM workshop_rounds WHERE workshop_id = ? AND round = ?").get(workshopId, round);
  return row ? row.event_date : null;
}

// What the website shows about a workshop: { id, title, price, places, image, taken, status, date }
// (status: "active", "full" or "finished"; date: of the current round, or null).
function publicWorkshop(id) {
  const { title, price, places, image } = WORKSHOPS[id];
  return { id, title, price, places, image, taken: takenPlaces(id), status: workshopStatus(id), date: roundDate(id, currentRound(id)) };
}

// GET /api/workshops -> all workshops (the cart uses it).
router.get("/api/workshops", (req, res) => res.json(Object.keys(WORKSHOPS).map(publicWorkshop)));

// GET /api/workshops/<id> -> one workshop, so the pages can show "2/6" and the fee.
router.get("/api/workshops/:id", (req, res) => {
  if (!Object.hasOwn(WORKSHOPS, req.params.id)) return res.status(404).json({ error: "Nepoznata radionica." });
  res.json(publicWorkshop(req.params.id));
});

// POST /api/workshops/<id>/notify  { email } -> "Obavesti me kada bude dostupno": remembers the address, and server/lib/restock.js
// e-mails it when the workshop can be joined again. Only for a workshop that is full or finished (limit: server/lib/notify-limit.js).
router.post("/api/workshops/:id/notify", (req, res) => {
  const email = cleanText(req.body?.email, MAX_LENGTH.email);
  if (!EMAIL_PATTERN.test(email)) return res.status(400).json({ error: "Upišite ispravan email." });
  if (isOverNotifyLimit(req.ip)) return res.status(429).json({ error: "Previše zahteva za kratko vreme. Pokušajte ponovo kasnije." });

  const id = req.params.id;
  if (!Object.hasOwn(WORKSHOPS, id)) return res.status(404).json({ error: "Nepoznata radionica." });
  if (workshopStatus(id) === "active") return res.status(409).json({ error: "Radionica je već dostupna." });

  const waiting = db.prepare("SELECT id FROM workshop_interest WHERE workshop_id = ? AND lower(email) = lower(?) AND notified_at IS NULL").get(id, email);
  if (!waiting) db.prepare("INSERT INTO workshop_interest (workshop_id, email) VALUES (?, ?)").run(id, email);
  res.status(201).json({ ok: true });
});

// ---- Buying a place: used by the order code (server/server.js) and the payment code (server/routes/payment.js) ----

// Thrown when a place cannot be taken; the message (in Serbian) is shown to the buyer.
class PlaceError extends Error {}

// Holds one place for a buyer while the order is being paid. Call it inside the order's database transaction,
// so two buyers can never take the last place together. Throws PlaceError when it cannot be taken.
// One person (same first and last name) can only take one place per workshop round; other details (e-mail, phone) may be shared.
function reservePlace(workshopId, person, orderId) {
  const workshop = WORKSHOPS[workshopId];
  if (workshopStatus(workshopId) === "finished") throw new PlaceError(`Radionica „${workshop.title}“ nije dostupna.`);

  const round = currentRound(workshopId);
  const key = sameNameKey(person.name);
  const names = db.prepare("SELECT name FROM workshop_signups WHERE workshop_id = ? AND round = ? AND status IN ('accepted', 'reserved')").all(workshopId, round);
  if (names.some((row) => sameNameKey(row.name) === key)) throw new PlaceError(`Već ste prijavljeni na radionicu „${workshop.title}“.`);
  if (takenPlaces(workshopId) >= workshop.places) throw new PlaceError(`Radionica „${workshop.title}“ je popunjena.`);

  db.prepare("INSERT INTO workshop_signups (workshop_id, name, email, phone, status, round, order_id) VALUES (?, ?, ?, ?, 'reserved', ?, ?)")
    .run(workshopId, person.name, person.email, person.phone, round, orderId);
}

// The order was paid: its held places become real signups.
function confirmPlaces(orderId) {
  db.prepare("UPDATE workshop_signups SET status = 'accepted' WHERE order_id = ? AND status = 'reserved'").run(orderId);
}

// The order was cancelled or not paid in time: its places are free again.
function releasePlaces(orderId) {
  db.prepare("UPDATE workshop_signups SET status = 'cancelled' WHERE order_id = ? AND status IN ('reserved', 'accepted')").run(orderId);
}

module.exports = { router, sameNameKey, WORKSHOPS, currentRound, roundDate, takenPlaces, workshopStatus, PlaceError, reservePlace, confirmPlaces, releasePlaces };
