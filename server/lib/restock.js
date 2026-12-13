// "Obavesti me kada bude dostupno": e-mails the people who asked to be told when a sold-out product is back,
// or when a full or finished workshop can be joined again.
// notifyRestocked() is called after every change that can make something available (admin product save, reopened workshop,
// removed workshop place, cancelled or expired order).
// Buyer e-mails are only pretended ("mock") until BUYER_EMAIL_FROM is set, same as for orders (see server/lib/email.js).
const db = require("./db");
const { WORKSHOPS, workshopStatus } = require("../routes/workshops");
const { STUDIO_NAME } = require("./config");
const { logEmail, postToResend, emailLayout, LOGO_ATTACHMENT, escapeHtml } = require("./email");

// Sends one e-mail for every waiting request whose product is visible and in stock again, then marks it as notified.
async function notifyRestocked() {
  const waiting = db.prepare(`
    SELECT i.id, i.email, p.name FROM product_interest i JOIN products p ON p.id = i.product_id
    WHERE i.notified_at IS NULL AND p.visible = 1 AND p.quantity >= 1 ORDER BY i.id
  `).all();
  const markDone = db.prepare("UPDATE product_interest SET notified_at = CURRENT_TIMESTAMP WHERE id = ?");
  for (const { id, email, name } of waiting) {
    markDone.run(id);   // first, so two quick calls never send the same e-mail twice
    await sendAvailableEmail({ email, subject: `„${name}“ je ponovo dostupno`, kind: "product_available",
      line: `Proizvod „${name}“, za koji ste tražili obaveštenje, ponovo je dostupan.`, how: "Posetite stranicu Proizvodi i dodajte ga u korpu dok ga ima." });
  }

  // Workshops that can be joined again (a place was freed or you reopened it).
  const waitingWorkshops = db.prepare("SELECT id, workshop_id, email FROM workshop_interest WHERE notified_at IS NULL ORDER BY id").all();
  const markWorkshopDone = db.prepare("UPDATE workshop_interest SET notified_at = CURRENT_TIMESTAMP WHERE id = ?");
  for (const { id, workshop_id: workshopId, email } of waitingWorkshops) {
    if (!Object.hasOwn(WORKSHOPS, workshopId) || workshopStatus(workshopId) !== "active") continue;
    markWorkshopDone.run(id);
    const title = WORKSHOPS[workshopId].title;
    await sendAvailableEmail({ email, subject: `Radionica „${title}“ je ponovo dostupna`, kind: "workshop_available", workshopId,
      line: `Radionica „${title}“, za koju ste tražili obaveštenje, ponovo je dostupna.`, how: "Posetite stranicu Radionice i prijavite se dok ima slobodnih mesta." });
  }
}

// The wording is here: edit the texts as you like.
async function sendAvailableEmail({ email, subject, kind, workshopId = null, line, how }) {
  const lines = [
    "Zdravo,",
    "",
    line,
    how,
    "",
    "Ako imate bilo kakvo pitanje, samo odgovorite na ovaj mejl.",
    "",
    STUDIO_NAME,
  ];
  const text = lines.join("\n");
  const html = emailLayout(lines.map((line) => (line ? `<p>${escapeHtml(line)}</p>` : "")).join(""));
  const entry = { workshopId, kind, recipient: email, subject, body: text };

  const from = process.env.BUYER_EMAIL_FROM;
  if (!from) {
    logEmail({ ...entry, result: "mock" });   // pretend mode: only recorded in the log
    return;
  }
  try {
    await postToResend({ from, to: [email], reply_to: process.env.ORDER_NOTIFY_EMAIL, subject, text, html, attachments: [LOGO_ATTACHMENT] });
    logEmail({ ...entry, result: "sent" });
  } catch (err) {
    logEmail({ ...entry, result: "failed", error: err.message });
    console.error(`Availability e-mail (${kind}) not sent. ${err.message}`);
  }
}

// Fire and forget: a problem here must never break an order or an admin save.
function notifyRestockedSoon() {
  notifyRestocked().catch((err) => console.error(`Restock notification failed: ${err.message}`));
}

module.exports = { notifyRestocked: notifyRestockedSoon };
