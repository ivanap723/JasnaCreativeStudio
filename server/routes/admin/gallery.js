// Admin routes of the Gallery module (admin page "Galerija"): which photos each album shows.
const express = require("express");
const { requireRow } = require("../../lib/route-helpers");
const { jpegBody } = require("../../lib/uploads");
const { allAlbums, photosOf, addGalleryPhoto, removeGalleryPhoto, orderGalleryPhotos } = require("../gallery");

const router = express.Router();
const albumExists = requireRow("gallery_albums", "Album ne postoji.");

// GET /api/admin/gallery -> all albums with their photos.
router.get("/api/admin/gallery", (req, res) => {
  res.json(allAlbums());
});

// POST /api/admin/gallery/2/photos  (the body is the JPEG file itself) -> adds a photo to the album, answers { photo: { id, url } }.
router.post("/api/admin/gallery/:id/photos", albumExists, jpegBody, (req, res) => {
  const { error, status, photo } = addGalleryPhoto(Number(req.params.id), req.body);
  if (error) return res.status(status).json({ error });
  res.status(201).json({ photo });
});

// PUT /api/admin/gallery/2/order  { ids: [photo ids in the new order] }
router.put("/api/admin/gallery/:id/order", albumExists, (req, res) => {
  const id = Number(req.params.id);
  const failure = orderGalleryPhotos(id, (req.body ?? {}).ids);
  if (failure) return res.status(failure.status).json({ error: failure.error });
  res.json({ photos: photosOf(id) });
});

// DELETE /api/admin/gallery/2/photos/7 -> takes a photo out of the album.
router.delete("/api/admin/gallery/:id/photos/:photoId", albumExists, (req, res) => {
  const id = Number(req.params.id);
  const failure = removeGalleryPhoto(id, Number(req.params.photoId));
  if (failure) return res.status(failure.status).json({ error: failure.error });
  res.json({ id });
});

module.exports = router;
