// Admin routes of the Workshops module: the board, the date of each round, adding and editing workshops, their pictures, and removing a place.
const express = require("express");
const db = require("../../lib/db");
const { MAX_LENGTH, WORKSHOP_MIN_PHOTOS, WORKSHOP_MAX_PHOTOS } = require("../../lib/config");
const { isRealDate } = require("../../lib/validation");
const { roundMoney } = require("../../lib/money");
const { jpegBody } = require("../../lib/uploads");
const { notifyRestocked } = require("../../lib/restock");
const { ActionError, removeWorkshopPlace } = require("../../lib/order-actions");
const { WORKSHOPS, addCustomWorkshop, updateWorkshop, saveWorkshopImage, photosOf, addWorkshopPhoto, removeWorkshopPhoto, currentRound, roundDate, takenPlaces, workshopStatus } = require("../workshops");

const router = express.Router();

// Answers 404 when `:id` is not a workshop.
function requireWorkshop(req, res, next) {
  if (!Object.hasOwn(WORKSHOPS, req.params.id)) return res.status(404).json({ error: "Radionica ne postoji." });
  next();
}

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
router.put("/api/admin/workshops/:id/rounds/:round/date", requireWorkshop, (req, res) => {
  const id = req.params.id;
  const round = Number(req.params.round);
  if (!Number.isInteger(round) || round < 1 || round > currentRound(id)) return res.status(404).json({ error: "Termin ne postoji." });

  const date = String(req.body?.date ?? "").trim();
  if (date && !isRealDate(date)) return res.status(400).json({ error: "Datum nije ispravan." });
  db.prepare("INSERT INTO workshop_rounds (workshop_id, round, event_date) VALUES (?, ?, ?) ON CONFLICT(workshop_id, round) DO UPDATE SET event_date = excluded.event_date")
    .run(id, round, date || null);
  res.json({ id, round, date: date || null });
});

// PUT /api/admin/workshops/image (a JPEG as the body) -> saves the picture of a new workshop and answers { image: "<file name>" }.
// The next request (POST /api/admin/workshops) names that file. Must stay above the routes with /:id.
router.put("/api/admin/workshops/image", jpegBody, (req, res) => {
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
  fields.price = roundMoney(fields.price);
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
router.put("/api/admin/workshops/:id", requireWorkshop, (req, res) => {
  const id = req.params.id;
  const { fields, error } = readWorkshopFields(req.body);
  if (error) return res.status(400).json({ error });
  if (fields.places < takenPlaces(id)) return res.status(400).json({ error: `Broj mesta ne može biti manji od broja zauzetih mesta (${takenPlaces(id)}).` });
  updateWorkshop(id, fields);
  res.json({ id, status: workshopStatus(id) });
});

// POST /api/admin/workshops/<id>/photos  { image: "<uploaded file name>" } -> adds a picture to a workshop (any workshop).
router.post("/api/admin/workshops/:id/photos", requireWorkshop, (req, res) => {
  const error = addWorkshopPhoto(req.params.id, String(req.body?.image ?? "").trim());
  if (error) return res.status(400).json({ error });
  res.status(201).json({ photos: photosOf(req.params.id) });
});

// DELETE /api/admin/workshops/<id>/photos/<photo id> -> removes a picture (a workshop keeps at least WORKSHOP_MIN_PHOTOS).
router.delete("/api/admin/workshops/:id/photos/:photoId", requireWorkshop, (req, res) => {
  const result = removeWorkshopPhoto(req.params.id, Number(req.params.photoId));
  if (result) return res.status(result.status).json({ error: result.error });
  res.json({ photos: photosOf(req.params.id) });
});

// DELETE /api/admin/workshops/signups/<signup id> -> from the workshop board: removes one person from the list of applied people.
router.delete("/api/admin/workshops/signups/:signupId", (req, res) => {
  const signupId = Number(req.params.signupId);
  // A finished workshop keeps its list of people as it was.
  const signup = db.prepare("SELECT workshop_id FROM workshop_signups WHERE id = ?").get(signupId);
  if (signup && Object.hasOwn(WORKSHOPS, signup.workshop_id) && workshopStatus(signup.workshop_id) === "finished") {
    return res.status(409).json({ error: "Radionica je završena, osobe se više ne mogu uklanjati sa liste." });
  }
  try {
    res.json(removeWorkshopPlace(signupId));
  } catch (err) {
    if (err instanceof ActionError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

// PUT /api/admin/workshops/napravi-ikebanu/status  { "status": "finished" }  or  { "status": "active" }
// finished: you mark the workshop as done (it takes no more signups).
// active: you reopen a finished one: a new round starts and the places count from 0 again.
router.put("/api/admin/workshops/:id/status", requireWorkshop, (req, res) => {
  const id = req.params.id;
  const newStatus = req.body?.status;

  const current = workshopStatus(id);
  const allowed = newStatus === "finished" ? current !== "finished" : newStatus === "active" && current === "finished";
  if (!allowed) return res.status(400).json({ error: "Ova promena statusa nije dozvoljena." });

  // Reopening starts a new round, and its date is required (and so are the pictures of the workshop).
  const date = String(req.body?.date ?? "").trim();
  if (newStatus === "active") {
    if (photosOf(id).length < WORKSHOP_MIN_PHOTOS) return res.status(400).json({ error: `Dodajte najmanje ${WORKSHOP_MIN_PHOTOS} slike radionici pre nego što je vratite u aktivne.` });
    if (!date) return res.status(400).json({ error: "Upišite novi datum radionice pre nego što je vratite u aktivne." });
    if (!isRealDate(date)) return res.status(400).json({ error: "Datum nije ispravan." });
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

module.exports = router;
