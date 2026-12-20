// Admin routes of the Shop module: products (stock, visibility, pictures).
const express = require("express");
const db = require("../../lib/db");
const { requireRow } = require("../../lib/route-helpers");
const { jpegBody } = require("../../lib/uploads");
const { notifyRestocked } = require("../../lib/restock");
const { validateProduct, photosOf, addProductPhoto, removeProductPhoto, removeAllProductPhotos } = require("../products");

const router = express.Router();
const productExists = requireRow("products", "Proizvod ne postoji.");

// GET /api/admin/products -> all products, also hidden ones, with their quantity.
router.get("/api/admin/products", (req, res) => {
  const rows = db.prepare("SELECT id, name, price, dimensions, description, visible, quantity FROM products ORDER BY id").all();
  res.json(rows.map((r) => ({ ...r, visible: r.visible === 1, photos: photosOf(r.id).map(({ id, url }) => ({ id, url })) })));
});

// POST /api/admin/products  { name, price, dimensions, description, quantity, visible } -> a new product
router.post("/api/admin/products", (req, res) => {
  const { error, product } = validateProduct(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const result = db.prepare("INSERT INTO products (name, price, dimensions, description, quantity, visible) VALUES (?, ?, ?, ?, ?, ?)")
    .run(product.name, product.price, product.dimensions, product.description, product.quantity, product.visible);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

// PUT /api/admin/products/3  { name, price, dimensions, description, quantity, visible }
router.put("/api/admin/products/:id", (req, res) => {
  const { error, product } = validateProduct(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const result = db.prepare("UPDATE products SET name = ?, price = ?, dimensions = ?, description = ?, quantity = ?, visible = ? WHERE id = ?")
    .run(product.name, product.price, product.dimensions, product.description, product.quantity, product.visible, Number(req.params.id));
  if (result.changes === 0) return res.status(404).json({ error: "Proizvod ne postoji." });
  notifyRestocked();   // back in stock (or made visible again): tell the people waiting for it
  res.json({ id: Number(req.params.id) });
});

// DELETE /api/admin/products/3 -> removes the product and its pictures (old orders keep the product name).
router.delete("/api/admin/products/:id", productExists, (req, res) => {
  const id = Number(req.params.id);
  db.prepare("DELETE FROM products WHERE id = ?").run(id);
  removeAllProductPhotos(id);
  res.json({ id });
});

// POST /api/admin/products/3/photos  (the body is the JPEG file itself) -> adds a picture, answers { photo: { id, url } }.
router.post("/api/admin/products/:id/photos", productExists, jpegBody, (req, res) => {
  const { error, status, photo } = addProductPhoto(Number(req.params.id), req.body);
  if (error) return res.status(status).json({ error });
  res.status(201).json({ photo });
});

// DELETE /api/admin/products/3/photos/7 -> removes one picture.
router.delete("/api/admin/products/:id/photos/:photoId", productExists, (req, res) => {
  const id = Number(req.params.id);
  const failure = removeProductPhoto(id, Number(req.params.photoId));
  if (failure) return res.status(failure.status).json({ error: failure.error });
  res.json({ id });
});

module.exports = router;
