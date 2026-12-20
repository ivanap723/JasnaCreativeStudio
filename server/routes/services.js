// Services: the cards on the Usluge page and the page of each service. They are in the database (tables `services` and
// `service_photos`) and are edited on the admin page "Usluge". This file has the public routes and the helpers the admin routes use.
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const db = require("../lib/db");
const { MAX_LENGTH, SERVICE_MAX_PHOTOS } = require("../lib/config");

const IMAGE_FOLDER = path.join(__dirname, "..", "..", "images", "services");
fs.mkdirSync(IMAGE_FOLDER, { recursive: true });
const UPLOADED_NAME = /^s-\d+-[a-z0-9]+\.jpg$/;

// The first service, copied into the table once (when it is empty) so it can be edited like any other.
// In "details" a line starting with "# " is a heading, a blank line starts a new paragraph.
if (db.prepare("SELECT COUNT(*) AS n FROM services").get().n === 0) {
  const details = [
    "Kontaktirajte nas kako bismo zajedno diskutovali o dekoru vašeg poslovnog prostora.",
    "# Kako počinju konsultacije\nKonsultacije započinju telefonskim pozivom ili mejlom, gde mi ukratko iznosite svoje ideje i želje, a mi vam dajemo savete i predloge.",
    "# Sastanak uživo\nNakon toga, zakazujemo sastanak uživo u prostorima Vaše kancelarije, kako bismo napravili detaljniji plan i stekli realni utisak o prirodi prostora koji se dekoriše.",
  ].join("\n\n");
  const id = Number(db.prepare("INSERT INTO services (title, summary, details, visible) VALUES (?, ?, ?, 1)")
    .run("Konsultacije o dekoru poslovnog prostora", "Opis uskoro.", details).lastInsertRowid);
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].forEach((n, i) =>
    db.prepare("INSERT INTO service_photos (service_id, file, position) VALUES (?, ?, ?)").run(id, `gallery/offices/${n}.jpg`, i + 1));
}

// [{ id, url }] in the order shown.
function photosOf(serviceId) {
  return db.prepare("SELECT id, file FROM service_photos WHERE service_id = ? ORDER BY position, id").all(serviceId)
    .map((photo) => ({ id: photo.id, url: `/images/${photo.file}` }));
}

const router = express.Router();

// GET /api/services -> the services shown on the website (visible ones), each with its picture addresses.
router.get("/api/services", (req, res) => {
  const rows = db.prepare("SELECT id, title, summary FROM services WHERE visible = 1 ORDER BY id").all();
  res.json(rows.map((row) => ({ ...row, photos: photosOf(row.id).map((photo) => photo.url) })));
});

// GET /api/services/3 -> one visible service with its details (the service page).
router.get("/api/services/:id", (req, res) => {
  const row = db.prepare("SELECT id, title, summary, details FROM services WHERE id = ? AND visible = 1").get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: "Usluga ne postoji." });
  res.json({ ...row, photos: photosOf(row.id).map((photo) => photo.url) });
});

// Checks the fields sent by the admin page. Returns { error } or { service } (cleaned data).
function validateService(body) {
  const title = String(body.title ?? "").trim();
  if (!title || title.length > MAX_LENGTH.serviceTitle) return { error: `Naziv je obavezan (najviše ${MAX_LENGTH.serviceTitle} znakova).` };
  const summary = String(body.summary ?? "").trim();
  if (summary.length > MAX_LENGTH.serviceSummary) return { error: `Kratak opis može imati najviše ${MAX_LENGTH.serviceSummary} znakova.` };
  const details = String(body.details ?? "").trim();
  if (details.length > MAX_LENGTH.serviceDetails) return { error: `Detaljan opis može imati najviše ${MAX_LENGTH.serviceDetails} znakova.` };
  if (typeof body.visible !== "boolean") return { error: "visible mora biti true ili false." };
  return { service: { title, summary, details, visible: body.visible ? 1 : 0 } };
}

// Saves an uploaded JPEG (shrunk in the browser) and returns its file name, or null when it is not a JPEG.
function saveServiceImage(bytes) {
  const isJpeg = Buffer.isBuffer(bytes) && bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!isJpeg) return null;
  const fileName = `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  fs.writeFileSync(path.join(IMAGE_FOLDER, fileName), bytes);
  return fileName;
}

// Adds an uploaded picture to the end of a service's pictures. Returns { error, status } or { photo }.
function addServicePhoto(serviceId, bytes) {
  const photos = photosOf(serviceId);
  if (photos.length >= SERVICE_MAX_PHOTOS) return { error: `Usluga može imati najviše ${SERVICE_MAX_PHOTOS} slika.`, status: 409 };
  const fileName = saveServiceImage(bytes);
  if (!fileName) return { error: "Slika mora biti JPEG.", status: 400 };
  const id = Number(db.prepare("INSERT INTO service_photos (service_id, file, position) VALUES (?, ?, ?)")
    .run(serviceId, `services/${fileName}`, photos.length + 1).lastInsertRowid);
  return { photo: { id, url: `/images/services/${fileName}` } };
}

// Deletes a picture file, only when it is one uploaded here (the gallery pictures belong to the site) and no service still uses it.
function deleteServiceFile(file) {
  if (!file.startsWith("services/") || !UPLOADED_NAME.test(path.basename(file))) return;
  if (!db.prepare("SELECT 1 FROM service_photos WHERE file = ?").get(file)) fs.rmSync(path.join(IMAGE_FOLDER, path.basename(file)), { force: true });
}

// Removes one picture. Returns an error { error, status } or null.
function removeServicePhoto(serviceId, photoId) {
  const photo = db.prepare("SELECT id, file FROM service_photos WHERE id = ? AND service_id = ?").get(photoId, serviceId);
  if (!photo) return { error: "Slika ne postoji.", status: 404 };
  db.prepare("DELETE FROM service_photos WHERE id = ?").run(photo.id);
  deleteServiceFile(photo.file);
  return null;
}

// Removes a service with its pictures.
function removeService(serviceId) {
  const files = db.prepare("SELECT file FROM service_photos WHERE service_id = ?").all(serviceId);
  db.prepare("DELETE FROM service_photos WHERE service_id = ?").run(serviceId);
  db.prepare("DELETE FROM services WHERE id = ?").run(serviceId);
  files.forEach((row) => deleteServiceFile(row.file));
}

module.exports = { router, validateService, photosOf, addServicePhoto, removeServicePhoto, removeService };
