// Gallery: the albums (carousels) on the Galerija page. They are in the database (tables `gallery_albums` and `gallery_photos`)
// and the photos shown are edited on the admin page "Galerija". This file has the public route and the helpers the admin routes use.
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const db = require("../lib/db");
const { GALLERY_MAX_PHOTOS } = require("../lib/config");

const UPLOAD_FOLDER_NAME = "gallery-uploads";   // inside images/; the old photos stay in images/gallery/<folder>/ (committed)
const IMAGE_FOLDER = path.join(__dirname, "..", "..", "images", UPLOAD_FOLDER_NAME);
fs.mkdirSync(IMAGE_FOLDER, { recursive: true });
const UPLOADED_NAME = /^g-\d+-[a-z0-9]+\.jpg$/;

// The albums and photos the site had before this page existed, copied into the tables once (when they are empty).
const FIRST_ALBUMS = [
  { title: "Novogodišnja dekoracija", folder: "new-year", count: 22 },
  { title: "Uskršnja dekoracija", folder: "easter", count: 6 },
  { title: "Dekoracija poslovnog prostora", folder: "offices", count: 13 },
  { title: "Venčanja", folder: "weddings", count: 32 },
  { title: "Buketi", folder: "bouquets", count: 6 },
];
if (db.prepare("SELECT COUNT(*) AS n FROM gallery_albums").get().n === 0) {
  FIRST_ALBUMS.forEach((album, albumIndex) => {
    const id = Number(db.prepare("INSERT INTO gallery_albums (title, position) VALUES (?, ?)").run(album.title, albumIndex + 1).lastInsertRowid);
    for (let n = 1; n <= album.count; n++) {
      db.prepare("INSERT INTO gallery_photos (album_id, file, position) VALUES (?, ?, ?)").run(id, `gallery/${album.folder}/${n}.jpg`, n);
    }
  });
}

// [{ id, url }] in the order shown.
function photosOf(albumId) {
  return db.prepare("SELECT id, file FROM gallery_photos WHERE album_id = ? ORDER BY position, id").all(albumId)
    .map((photo) => ({ id: photo.id, url: `/images/${photo.file}` }));
}

// The albums with their photos (also empty ones), in the order shown.
function allAlbums() {
  return db.prepare("SELECT id, title FROM gallery_albums ORDER BY position, id").all()
    .map((album) => ({ ...album, photos: photosOf(album.id) }));
}

const router = express.Router();

// GET /api/gallery -> the albums shown on the website (those with at least one photo).
router.get("/api/gallery", (req, res) => {
  res.json(allAlbums().filter((album) => album.photos.length > 0).map((album) => ({ id: album.id, title: album.title, photos: album.photos.map((photo) => photo.url) })));
});

// Saves an uploaded JPEG (shrunk in the browser) and returns its file name, or null when it is not a JPEG.
function saveGalleryImage(bytes) {
  const isJpeg = Buffer.isBuffer(bytes) && bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!isJpeg) return null;
  const fileName = `g-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  fs.writeFileSync(path.join(IMAGE_FOLDER, fileName), bytes);
  return fileName;
}

// Adds an uploaded picture to the end of an album. Returns { error, status } or { photo }.
function addGalleryPhoto(albumId, bytes) {
  const photos = photosOf(albumId);
  if (photos.length >= GALLERY_MAX_PHOTOS) return { error: `Album može imati najviše ${GALLERY_MAX_PHOTOS} slika.`, status: 409 };
  const fileName = saveGalleryImage(bytes);
  if (!fileName) return { error: "Slika mora biti JPEG.", status: 400 };
  const id = Number(db.prepare("INSERT INTO gallery_photos (album_id, file, position) VALUES (?, ?, ?)")
    .run(albumId, `${UPLOAD_FOLDER_NAME}/${fileName}`, photos.length + 1).lastInsertRowid);
  return { photo: { id, url: `/images/${UPLOAD_FOLDER_NAME}/${fileName}` } };
}

// Removes a photo from the album. Its file is deleted only when it was uploaded here (the old photos in images/gallery/ are committed
// with the site and stay on disk, so nothing is lost for good). Returns an error { error, status } or null.
function removeGalleryPhoto(albumId, photoId) {
  const photo = db.prepare("SELECT id, file FROM gallery_photos WHERE id = ? AND album_id = ?").get(photoId, albumId);
  if (!photo) return { error: "Slika ne postoji.", status: 404 };
  db.prepare("DELETE FROM gallery_photos WHERE id = ?").run(photo.id);
  if (photo.file.startsWith(`${UPLOAD_FOLDER_NAME}/`) && UPLOADED_NAME.test(path.basename(photo.file))) {
    fs.rmSync(path.join(IMAGE_FOLDER, path.basename(photo.file)), { force: true });
  }
  return null;
}

// Saves a new order: `ids` must be exactly the photo ids of the album. Returns an error { error, status } or null.
function orderGalleryPhotos(albumId, ids) {
  const current = photosOf(albumId).map((photo) => photo.id);
  const valid = Array.isArray(ids) && ids.length === current.length && new Set(ids).size === ids.length && ids.every((id) => current.includes(id));
  if (!valid) return { error: "Neispravan redosled slika.", status: 400 };
  const update = db.prepare("UPDATE gallery_photos SET position = ? WHERE id = ?");
  ids.forEach((id, i) => update.run(i + 1, id));
  return null;
}

module.exports = { router, allAlbums, photosOf, addGalleryPhoto, removeGalleryPhoto, orderGalleryPhotos };
