// Saving and deleting uploaded pictures, shared by products, services, gallery and workshops.
// The admin pages shrink every photo to a JPEG in the browser; the server still checks the first bytes (never trust the browser).
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const { UPLOAD_MAX_SIZE } = require("./config");

// Route middleware: reads a JPEG sent as the request body into req.body (a Buffer), at most UPLOAD_MAX_SIZE.
const jpegBody = express.raw({ type: "image/jpeg", limit: UPLOAD_MAX_SIZE });

// Saves a JPEG into `folder` under a new name `<prefix>-<time>-<random>.jpg` (a new name each time, so browsers never show an old photo).
// Returns the file name, or null when `bytes` is not a JPEG.
function saveJpeg(folder, prefix, bytes) {
  const isJpeg = Buffer.isBuffer(bytes) && bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!isJpeg) return null;
  const fileName = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  fs.writeFileSync(path.join(folder, fileName), bytes);
  return fileName;
}

// Deletes a picture file inside `folder` (only the file name is used, so a path can never leave the folder).
function deleteFile(folder, fileName) {
  if (fileName) fs.rmSync(path.join(folder, path.basename(fileName)), { force: true });
}

module.exports = { jpegBody, saveJpeg, deleteFile };
