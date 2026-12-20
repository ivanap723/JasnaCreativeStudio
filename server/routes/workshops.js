// Workshops: their data (title, fee, places) and the places taken. A place is bought through the cart like a product:
// the order holds the place while it is being paid (reservePlace), payment confirms it, cancelling or not paying frees it.
// The e-mails for a paid place are sent from server/routes/payment.js (see server/lib/workshop-email.js).
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const db = require("../lib/db");
const { cleanText, EMAIL_PATTERN } = require("../lib/validation");
const { isOverNotifyLimit } = require("../lib/notify-limit");
const { MAX_LENGTH, WORKSHOP_MIN_PHOTOS, WORKSHOP_MAX_PHOTOS } = require("../lib/config");

// Workshops open for signup. The id is stored with every signup and e-mail log entry; never change an id
// that already has signups. The title, fee (price, in euros), places, location and description are the only copy: the workshop pages and the cart load
// them from the server. The pictures are in the table workshop_photos (managed on the admin page).
const WORKSHOPS = {
  "novogodisnja-ikebana": {
    title: "Napravi svoju novogodišnju ikebanu!", price: 25, places: 6, location: "Zrenjanin",
    description: [
      "Na ovoj radionici naučićeš kako da napraviš svoju novogodišnju ikebanu od nule! Učićemo o samoj strukturi ikebane, o različitim elementima ikebane, kombinaciji boja i tekstura...i što je najvažnije, učićemo da budemo kreativni i da se zabavimo!",
      "Radionica je namenjena za mali broj ljudi, kako bi atmosfera bila intimnija i opuštenija.",
      "Sav materijal je obezbeđen.",
    ].join("\n\n"),
    firstPhotos: [4, 21, 15, 11, 8, 3, 6, 9].map((n) => `gallery/new-year/${n}.jpg`),   // the pictures it starts with (then managed on the admin page)
  },
};

// Workshops added on the admin page (table custom_workshops) join the list when the server starts, and when one is added.
// They have a location and a description of their own (the first workshop has them in its HTML pages).
const IMAGE_FOLDER = path.join(__dirname, "..", "..", "images", "workshops");
fs.mkdirSync(IMAGE_FOLDER, { recursive: true });
const CUSTOM_IMAGE_NAME = /^w-\d+-[a-z0-9]+\.jpg$/;

// The workshops written in the code above are copied into the table once, so they can be edited on the admin page like the others
// (from then on the table is the copy that counts and the text above is only the starting point).
const BUILT_IN = new Set(Object.keys(WORKSHOPS));
const FIRST_PHOTOS = Object.fromEntries(Object.entries(WORKSHOPS).filter(([, w]) => w.firstPhotos).map(([id, w]) => [id, w.firstPhotos]));
for (const [id, w] of Object.entries(WORKSHOPS)) {
  db.prepare("INSERT OR IGNORE INTO custom_workshops (id, title, price, places, image, location, description) VALUES (?, ?, ?, ?, '', ?, ?)")
    .run(id, w.title, w.price, w.places, w.location, w.description);
}

function rememberCustomWorkshop(row) {
  WORKSHOPS[row.id] = { title: row.title, price: row.price, places: row.places, location: row.location, description: row.description, custom: !BUILT_IN.has(row.id) };
}
db.prepare("SELECT * FROM custom_workshops ORDER BY created_at, id").all().forEach(rememberCustomWorkshop);

// Saves new text, price and places of a workshop (the admin's "Izmeni"). Its column (Aktivna, Popunjena, Završena) is not touched
// by this: it is worked out from the signups as before.
function updateWorkshop(id, { title, price, places, location, description }) {
  db.prepare("UPDATE custom_workshops SET title = ?, price = ?, places = ?, location = ?, description = ? WHERE id = ?")
    .run(title, price, places, location, description, id);
  Object.assign(WORKSHOPS[id], { title, price, places, location, description });
}

// ---- The pictures of a workshop ----
// A workshop that has none yet gets its first ones: the built-in workshop its gallery pictures, an added one its single old picture.
const countPhotos = db.prepare("SELECT COUNT(*) AS n FROM workshop_photos WHERE workshop_id = ?");
const insertPhoto = db.prepare("INSERT INTO workshop_photos (workshop_id, file, position) VALUES (?, ?, ?)");
for (const row of db.prepare("SELECT id, image FROM custom_workshops").all()) {
  if (countPhotos.get(row.id).n === 0 && row.image) insertPhoto.run(row.id, `workshops/${row.image}`, 1);
}
for (const [id, files] of Object.entries(FIRST_PHOTOS)) {
  if (countPhotos.get(id).n === 0) files.forEach((file, i) => insertPhoto.run(id, file, i + 1));
}

// [{ id, file }] in the order shown.
function photosOf(workshopId) {
  return db.prepare("SELECT id, file FROM workshop_photos WHERE workshop_id = ? ORDER BY position, id").all(workshopId);
}

// Is this the name of a picture uploaded on the admin page (and is the file there)?
function isUploadedImage(fileName) {
  return typeof fileName === "string" && CUSTOM_IMAGE_NAME.test(fileName) && fs.existsSync(path.join(IMAGE_FOLDER, fileName));
}

// Adds an uploaded picture to the end of a workshop's pictures. Returns an error text, or null when it was added.
function addWorkshopPhoto(workshopId, fileName) {
  if (!isUploadedImage(fileName)) return "Slika nije pronađena. Dodajte je ponovo.";
  const photos = photosOf(workshopId);
  if (photos.length >= WORKSHOP_MAX_PHOTOS) return `Radionica može imati najviše ${WORKSHOP_MAX_PHOTOS} slika.`;
  insertPhoto.run(workshopId, `workshops/${fileName}`, photos.length + 1);
  return null;
}

// Removes one picture (never below the minimum). Returns an error text, or null when it was removed.
function removeWorkshopPhoto(workshopId, photoId) {
  const photos = photosOf(workshopId);
  const photo = photos.find((p) => p.id === photoId);
  if (!photo) return { error: "Slika ne postoji.", status: 404 };
  if (photos.length <= WORKSHOP_MIN_PHOTOS) return { error: `Radionica mora imati najmanje ${WORKSHOP_MIN_PHOTOS} slike.`, status: 409 };
  db.prepare("DELETE FROM workshop_photos WHERE id = ?").run(photo.id);
  // Only uploaded files are deleted (the gallery pictures belong to the site), and only when no workshop still uses the file.
  if (photo.file.startsWith("workshops/") && !db.prepare("SELECT 1 FROM workshop_photos WHERE file = ?").get(photo.file)) {
    fs.rmSync(path.join(IMAGE_FOLDER, path.basename(photo.file)), { force: true });
  }
  return null;
}

// Saves an uploaded JPEG (shrunk in the browser) and returns its file name, or null when it is not a JPEG.
function saveWorkshopImage(bytes) {
  const isJpeg = Buffer.isBuffer(bytes) && bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!isJpeg) return null;
  const fileName = `w-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  fs.writeFileSync(path.join(IMAGE_FOLDER, fileName), bytes);
  return fileName;
}

// Adds a workshop made on the admin page. It starts as finished ("Završena"): it is opened by setting its date and reopening it.
// The id is made from the title (and a number when it is taken); it is stored with every signup, so it never changes.
// images: the uploaded picture names (at least WORKSHOP_MIN_PHOTOS). Returns the id, or null when a picture is missing.
function addCustomWorkshop({ title, price, places, images, location, description }) {
  if (!images.every(isUploadedImage)) return null;
  const base = title.toLowerCase().replace(/đ/g, "dj").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "radionica";
  let id = base;
  for (let n = 2; Object.hasOwn(WORKSHOPS, id); n++) id = `${base}-${n}`;
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO custom_workshops (id, title, price, places, image, location, description) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, title, price, places, images[0], location, description);
    images.forEach((file, i) => insertPhoto.run(id, `workshops/${file}`, i + 1));
    db.prepare("INSERT INTO workshop_state (workshop_id, finished) VALUES (?, 1) ON CONFLICT(workshop_id) DO UPDATE SET finished = 1").run(id);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  rememberCustomWorkshop({ id, title, price, places, location, description });
  return id;
}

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

// What the website shows about a workshop: { id, title, price, places, photos, image_url, taken, status, date, custom, location, description }
// (status: "active", "full" or "finished"; date: of the current round, or null; photos: the picture addresses in the order shown,
// image_url the first of them; custom: added on the admin page).
function publicWorkshop(id) {
  const { title, price, places, custom = false, location = null, description = null } = WORKSHOPS[id];
  const photos = photosOf(id).map((photo) => `/images/${photo.file}`);
  return { id, title, price, places, photos, image_url: photos[0] || null, custom, location, description, taken: takenPlaces(id), status: workshopStatus(id), date: roundDate(id, currentRound(id)) };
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

module.exports = { router, sameNameKey, WORKSHOPS, addCustomWorkshop, updateWorkshop, saveWorkshopImage, photosOf, addWorkshopPhoto, removeWorkshopPhoto, currentRound, roundDate, takenPlaces, workshopStatus, PlaceError, reservePlace, confirmPlaces, releasePlaces };
