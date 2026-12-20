// Admin route of the e-mail log (three admin pages: order, workshop and contact-form e-mails).
const express = require("express");
const db = require("../../lib/db");
const { EMAIL_LOG_DEFAULT_DAYS } = require("../../lib/config");

const router = express.Router();

// GET /api/admin/emails?days=30&scope=orders -> the email log, newest first. Nothing is ever deleted.
// days: how far back to look (default 30); "all" shows everything.
// scope: "orders" (order e-mails), "workshops" (workshop e-mails), "inquiries" (messages from the contact form);
// without it, all e-mails.
router.get("/api/admin/emails", (req, res) => {
  const days = req.query.days === "all" ? null : Math.max(parseInt(req.query.days, 10) || EMAIL_LOG_DEFAULT_DAYS, 1);
  const scopes = {
    orders: " AND workshop_id IS NULL AND kind != 'owner_contact_message'",
    workshops: " AND workshop_id IS NOT NULL",
    inquiries: " AND kind = 'owner_contact_message'",
  };
  const scope = scopes[req.query.scope] || "";
  const since = days ? "datetime('now', ?)" : "'0000-01-01'";   // "all": from the very beginning
  res.json(
    db.prepare(`SELECT * FROM emails WHERE created_at >= ${since}${scope} ORDER BY id DESC`).all(...(days ? [`-${days} days`] : []))
  );
});

module.exports = router;
