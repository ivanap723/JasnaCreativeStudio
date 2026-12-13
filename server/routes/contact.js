// Contact form: POST /api/contact sends the visitor's message to you by e-mail (ORDER_NOTIFY_EMAIL).
// The e-mail is also written to the e-mail log (admin page "E-mailovi upita"). Pressing "Reply" writes to the visitor.
const express = require("express");
const { validateMessage } = require("../lib/validation");
const { sendContactEmail } = require("../lib/email");

const { CONTACT_LIMIT, CONTACT_WINDOW_MINUTES } = require("../lib/config");

const router = express.Router();

// Simple protection against someone flooding your inbox (limits are in config.js).
// Kept in memory only, so it starts from zero when the server restarts.
const LIMIT = CONTACT_LIMIT;
const WINDOW_MS = CONTACT_WINDOW_MINUTES * 60 * 1000;
const recent = new Map();   // ip -> times of the latest messages

function isOverLimit(ip) {
  const now = Date.now();
  const times = (recent.get(ip) || []).filter((time) => now - time < WINDOW_MS);
  if (times.length >= LIMIT) {
    recent.set(ip, times);
    return true;
  }
  recent.set(ip, [...times, now]);
  return false;
}

// Body: { name, email, message }.
router.post("/api/contact", async (req, res) => {
  const body = req.body ?? {};
  const result = validateMessage(body.name, body.email, body.message);
  if (result.error) return res.status(400).json({ error: result.error });

  if (isOverLimit(req.ip)) {
    return res.status(429).json({ error: "Previše poruka za kratko vreme. Pokušajte ponovo kasnije." });
  }

  try {
    await sendContactEmail(result);
  } catch (err) {
    console.error(`Contact message not sent. ${err.message}`);
    return res.status(502).json({ error: "Poruka trenutno nije poslata. Pokušajte ponovo kasnije." });
  }
  res.status(201).json({ ok: true });
});

module.exports = { router };
