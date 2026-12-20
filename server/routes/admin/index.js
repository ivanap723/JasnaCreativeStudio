// Admin area: the login check and the routers of the admin pages.
// Everything here is behind a username/password (HTTP Basic auth built into the browser).
// The routes of each module are in their own file in this folder; the login below covers all of them.
const express = require("express");
const crypto = require("crypto");
const { STUDIO_NAME, ADMIN_LOGIN_MAX_FAILS, ADMIN_LOGIN_BLOCK_MINUTES } = require("../../lib/config");

// Wrong-password counter per IP address (kept in memory): { fails, blockedUntil }.
const loginFailures = new Map();

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest();
}

// Username is "admin"; the password is ADMIN_PASSWORD from .env. Without a password the admin stays locked.
function requireAdmin(req, res, next) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return res.status(503).send("Admin is locked: set ADMIN_PASSWORD in .env and restart the server.");

  const record = loginFailures.get(req.ip) || { fails: 0, blockedUntil: 0 };
  if (record.blockedUntil > Date.now()) {
    return res.status(429).send("Previše pogrešnih pokušaja. Pokušajte ponovo za nekoliko minuta.");
  }

  const [scheme, encoded] = (req.headers.authorization || "").split(" ");
  const [user, ...rest] = Buffer.from(encoded || "", "base64").toString().split(":");
  // Compare hashes in constant time, so response timing does not reveal the password.
  const ok = scheme === "Basic" && user === "admin" && crypto.timingSafeEqual(sha256(rest.join(":")), sha256(password));
  if (!ok) {
    // A request without any login is just the browser asking for the login box: it is not a wrong guess.
    if (req.headers.authorization) {
      record.fails += 1;
      if (record.fails >= ADMIN_LOGIN_MAX_FAILS) {
        record.fails = 0;
        record.blockedUntil = Date.now() + ADMIN_LOGIN_BLOCK_MINUTES * 60 * 1000;
      }
      loginFailures.set(req.ip, record);
    }
    res.set("WWW-Authenticate", 'Basic realm="' + STUDIO_NAME + ' admin"');
    return res.status(401).send("Login required");
  }
  loginFailures.delete(req.ip);
  next();
}

// CSRF protection: the browser attaches the saved admin login to EVERY request to this site, also to one started by another
// website the owner has open. So a request that changes something (not GET) must come from our own pages. Browsers say where a
// request comes from: `Sec-Fetch-Site` (all current browsers) or `Origin`. Tools such as curl send neither and are not a CSRF risk
// (an attack needs the victim's browser), so they pass and still need the password.
function blockCrossSiteChanges(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const fetchSite = req.get("Sec-Fetch-Site");
  const origin = req.get("Origin");
  let fromOurPages = true;
  if (fetchSite) fromOurPages = fetchSite === "same-origin" || fetchSite === "none";
  else if (origin) fromOurPages = origin.replace(/^https?:\/\//, "") === req.get("Host");
  if (!fromOurPages) return res.status(403).json({ error: "Zahtev nije stigao sa stranice sajta." });
  next();
}

const router = express.Router();

// The admin pages and every /api/admin route need the login (and must not be changed from another website).
router.use(["/pages/admin", "/api/admin"], blockCrossSiteChanges, requireAdmin);

// One file per module (remove a module: delete its line and its file).
router.use(require("../analytics"));   // Analiza podataka (read-only numbers)
router.use(require("./orders"));       // Shop: orders
router.use(require("./products"));     // Shop: products
router.use(require("./emails"));       // Shop and Workshops: the e-mail log
router.use(require("./workshops"));    // Workshops
router.use(require("./services"));     // Services
router.use(require("./gallery"));      // Gallery

module.exports = router;
