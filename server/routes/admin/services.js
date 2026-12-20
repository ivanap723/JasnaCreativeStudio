// Admin routes of the Services module (admin page "Usluge").
const express = require("express");
const db = require("../../lib/db");
const { requireRow } = require("../../lib/route-helpers");
const { jpegBody } = require("../../lib/uploads");
const { validateService, photosOf, addServicePhoto, removeServicePhoto, removeService } = require("../services");

const router = express.Router();
const serviceExists = requireRow("services", "Usluga ne postoji.");

// GET /api/admin/services -> all services, also hidden ones, with their pictures.
router.get("/api/admin/services", (req, res) => {
  const rows = db.prepare("SELECT id, title, summary, details, visible FROM services ORDER BY id").all();
  res.json(rows.map((r) => ({ ...r, visible: r.visible === 1, photos: photosOf(r.id) })));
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
  if (service.visible && photosOf(id).length === 0) return res.status(409).json({ error: "Dodajte bar jednu sliku pre nego što usluga bude prikazana na sajtu." });
  const result = db.prepare("UPDATE services SET title = ?, summary = ?, details = ?, visible = ? WHERE id = ?")
    .run(service.title, service.summary, service.details, service.visible, id);
  if (result.changes === 0) return res.status(404).json({ error: "Usluga ne postoji." });
  res.json({ id });
});

// DELETE /api/admin/services/3 -> removes the service and its uploaded pictures.
router.delete("/api/admin/services/:id", serviceExists, (req, res) => {
  const id = Number(req.params.id);
  removeService(id);
  res.json({ id });
});

// POST /api/admin/services/3/photos  (the body is the JPEG file itself) -> adds a picture, answers { photo: { id, url } }.
router.post("/api/admin/services/:id/photos", serviceExists, jpegBody, (req, res) => {
  const { error, status, photo } = addServicePhoto(Number(req.params.id), req.body);
  if (error) return res.status(status).json({ error });
  res.status(201).json({ photo });
});

// DELETE /api/admin/services/3/photos/7 -> removes a picture. A shown service keeps at least one.
router.delete("/api/admin/services/:id/photos/:photoId", serviceExists, (req, res) => {
  const id = Number(req.params.id);
  const service = db.prepare("SELECT visible FROM services WHERE id = ?").get(id);
  if (service.visible === 1 && photosOf(id).length <= 1) return res.status(409).json({ error: "Prikazana usluga mora imati bar jednu sliku. Prvo je sakrijte." });
  const failure = removeServicePhoto(id, Number(req.params.photoId));
  if (failure) return res.status(failure.status).json({ error: failure.error });
  res.json({ id });
});

module.exports = router;
