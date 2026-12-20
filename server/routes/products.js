// Products: the list is in the database (table `products`) and is edited on the admin page "Proizvodi".
// This file has the public route (GET /api/products) and the helpers the admin routes use.
const express = require("express");
const fs = require("fs");
const path = require("path");
const db = require("../lib/db");
const { MAX_STOCK_QUANTITY, MAX_LENGTH, PRODUCT_MAX_PHOTOS } = require("../lib/config");
const { cleanText, EMAIL_PATTERN } = require("../lib/validation");
const { isOverNotifyLimit } = require("../lib/notify-limit");

const IMAGE_FOLDER = path.join(__dirname, "..", "..", "images", "products");
fs.mkdirSync(IMAGE_FOLDER, { recursive: true });

const router = express.Router();

// GET /api/products -> the products shown on the website, with how many are left.
router.get("/api/products", (req, res) => {
  const rows = db.prepare("SELECT id, name, price, dimensions, description, image, quantity FROM products WHERE visible = 1 ORDER BY id").all();
  res.json(rows.map((product) => ({ ...product, photos: photosOf(product.id).map((photo) => photo.url), available: product.quantity >= 1 })));
});

// GET /api/products/3 -> one visible product (the product page, pages/shop/product.html).
router.get("/api/products/:id", (req, res) => {
  const product = db.prepare("SELECT id, name, price, dimensions, description, image, quantity FROM products WHERE id = ? AND visible = 1").get(Number(req.params.id));
  if (!product) return res.status(404).json({ error: "Proizvod ne postoji." });
  res.json({ ...product, photos: photosOf(product.id).map((photo) => photo.url), available: product.quantity >= 1 });
});

// POST /api/products/3/notify  { email } -> "Obavesti me kada bude dostupno": remembers the address, and server/lib/restock.js
// e-mails it when the product is back. Only for a visible product that is sold out (limit: server/lib/notify-limit.js).
router.post("/api/products/:id/notify", (req, res) => {
  const email = cleanText(req.body?.email, MAX_LENGTH.email);
  if (!EMAIL_PATTERN.test(email)) return res.status(400).json({ error: "Upišite ispravan email." });

  if (isOverNotifyLimit(req.ip)) return res.status(429).json({ error: "Previše zahteva za kratko vreme. Pokušajte ponovo kasnije." });

  const product = db.prepare("SELECT id, quantity FROM products WHERE id = ? AND visible = 1").get(Number(req.params.id));
  if (!product) return res.status(404).json({ error: "Proizvod ne postoji." });
  if (product.quantity >= 1) return res.status(409).json({ error: "Proizvod je već dostupan." });

  const waiting = db.prepare("SELECT id FROM product_interest WHERE product_id = ? AND lower(email) = lower(?) AND notified_at IS NULL").get(product.id, email);
  if (!waiting) db.prepare("INSERT INTO product_interest (product_id, email) VALUES (?, ?)").run(product.id, email);
  res.status(201).json({ ok: true });
});

// Checks the fields sent by the admin page. Returns { error } or { product } (cleaned data).
function validateProduct(body) {
  const name = String(body.name ?? "").trim();
  if (!name || name.length > MAX_LENGTH.productName) return { error: `Naziv je obavezan (najviše ${MAX_LENGTH.productName} znakova).` };

  const price = Number(body.price);
  if (!Number.isFinite(price) || price < 0 || price > 1000000) return { error: "Cena mora biti broj od 0 naviše." };

  const dimensions = String(body.dimensions ?? "").trim();
  if (dimensions.length > MAX_LENGTH.productDimensions) return { error: `Dimenzije mogu imati najviše ${MAX_LENGTH.productDimensions} znakova.` };

  const description = String(body.description ?? "").trim();
  if (description.length > MAX_LENGTH.productDescription) return { error: `Opis može imati najviše ${MAX_LENGTH.productDescription} znakova.` };

  const quantity = Number(body.quantity);
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_STOCK_QUANTITY) return { error: "Količina mora biti ceo broj od 0 naviše." };

  if (typeof body.visible !== "boolean") return { error: "visible mora biti true ili false." };

  return { product: { name, price: Math.round(price * 100) / 100, dimensions, description, quantity, visible: body.visible ? 1 : 0 } };
}

// [{ id, file, url }] the pictures of a product in the order shown.
function photosOf(productId) {
  return db.prepare("SELECT id, file FROM product_photos WHERE product_id = ? ORDER BY position, id").all(productId)
    .map((photo) => ({ id: photo.id, file: photo.file, url: `/images/products/${encodeURIComponent(photo.file)}` }));
}

// products.image always holds the first picture (the cart and orders use it).
function syncFirstPhoto(productId) {
  const first = photosOf(productId)[0];
  db.prepare("UPDATE products SET image = ? WHERE id = ?").run(first ? first.file : null, productId);
}

// Deletes a photo file (only inside images/products/; the name comes from our own database).
function deleteImageFile(fileName) {
  if (fileName) fs.rmSync(path.join(IMAGE_FOLDER, path.basename(fileName)), { force: true });
}

// Saves an uploaded JPEG (the admin page shrinks every photo to a JPEG first) and returns its file name, or null when it is not a JPEG.
function saveImageFile(productId, bytes) {
  const isJpeg = Buffer.isBuffer(bytes) && bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!isJpeg) return null;
  const fileName = `${productId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`;   // a new name each time, so browsers do not show an old photo
  fs.writeFileSync(path.join(IMAGE_FOLDER, fileName), bytes);
  return fileName;
}

// Adds an uploaded picture to the end of a product's pictures. Returns { error, status } or { photo }.
function addProductPhoto(productId, bytes) {
  const photos = photosOf(productId);
  if (photos.length >= PRODUCT_MAX_PHOTOS) return { error: `Proizvod može imati najviše ${PRODUCT_MAX_PHOTOS} slika.`, status: 409 };
  const fileName = saveImageFile(productId, bytes);
  if (!fileName) return { error: "Slika mora biti JPEG.", status: 400 };
  const id = Number(db.prepare("INSERT INTO product_photos (product_id, file, position) VALUES (?, ?, ?)").run(productId, fileName, photos.length + 1).lastInsertRowid);
  syncFirstPhoto(productId);
  return { photo: { id, url: `/images/products/${encodeURIComponent(fileName)}` } };
}

// Removes one picture (and its file). Returns { error, status } or null.
function removeProductPhoto(productId, photoId) {
  const photo = db.prepare("SELECT id, file FROM product_photos WHERE id = ? AND product_id = ?").get(photoId, productId);
  if (!photo) return { error: "Slika ne postoji.", status: 404 };
  db.prepare("DELETE FROM product_photos WHERE id = ?").run(photo.id);
  deleteImageFile(photo.file);
  syncFirstPhoto(productId);
  return null;
}

// Removes all pictures of a product (it was deleted).
function removeAllProductPhotos(productId) {
  db.prepare("SELECT file FROM product_photos WHERE product_id = ?").all(productId).forEach((photo) => deleteImageFile(photo.file));
  db.prepare("DELETE FROM product_photos WHERE product_id = ?").run(productId);
}

module.exports = { router, validateProduct, photosOf, addProductPhoto, removeProductPhoto, removeAllProductPhotos };
