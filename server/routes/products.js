// Products: the list is in the database (table `products`) and is edited on the admin page "Proizvodi".
// This file has the public route (GET /api/products) and the helpers the admin routes use.
const express = require("express");
const fs = require("fs");
const path = require("path");
const db = require("../lib/db");
const { MAX_STOCK_QUANTITY, MAX_LENGTH } = require("../lib/config");
const { cleanText, EMAIL_PATTERN } = require("../lib/validation");
const { isOverNotifyLimit } = require("../lib/notify-limit");

const IMAGE_FOLDER = path.join(__dirname, "..", "..", "images", "products");
fs.mkdirSync(IMAGE_FOLDER, { recursive: true });

const router = express.Router();

// GET /api/products -> the products shown on the website, with how many are left.
router.get("/api/products", (req, res) => {
  const rows = db.prepare("SELECT id, name, price, description, image, quantity FROM products WHERE visible = 1 ORDER BY id").all();
  res.json(rows.map((product) => ({ ...product, available: product.quantity >= 1 })));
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

  const description = String(body.description ?? "").trim();
  if (description.length > MAX_LENGTH.productDescription) return { error: `Opis može imati najviše ${MAX_LENGTH.productDescription} znakova.` };

  const quantity = Number(body.quantity);
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_STOCK_QUANTITY) return { error: "Količina mora biti ceo broj od 0 naviše." };

  if (typeof body.visible !== "boolean") return { error: "visible mora biti true ili false." };

  return { product: { name, price: Math.round(price * 100) / 100, description, quantity, visible: body.visible ? 1 : 0 } };
}

// Deletes a photo file (only inside images/products/; the name comes from our own database).
function deleteImageFile(fileName) {
  if (fileName) fs.rmSync(path.join(IMAGE_FOLDER, path.basename(fileName)), { force: true });
}

// Saves an uploaded JPEG (the admin page shrinks every photo to a JPEG first) and returns its file name.
function saveImageFile(productId, bytes) {
  const isJpeg = Buffer.isBuffer(bytes) && bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!isJpeg) return null;
  const fileName = `${productId}-${Date.now()}.jpg`;   // a new name each time, so browsers do not show the old photo
  fs.writeFileSync(path.join(IMAGE_FOLDER, fileName), bytes);
  return fileName;
}

module.exports = { router, validateProduct, deleteImageFile, saveImageFile };
