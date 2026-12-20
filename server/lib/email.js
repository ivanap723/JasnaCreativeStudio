// Sends emails through Resend (https://resend.com) and keeps a log of every email in the database
// (table "emails", shown in the admin page "Emailovi").
// Settings come from the .env file: RESEND_API_KEY, ORDER_NOTIFY_EMAIL and (later) BUYER_EMAIL_FROM.
const fs = require("fs");
const path = require("path");
const db = require("./db");
const { STUDIO_NAME, EMAIL_BG_COLOR, EMAIL_TEXT_COLOR, EMAIL_LINK_COLOR, EMAIL_LOGO_WIDTH, EMAIL_TEXT_SIZE } = require("./config");

// While you have no verified domain, Resend only allows this test sender, and only to your own address.
const FROM = `${STUDIO_NAME} <onboarding@resend.dev>`;

// Text typed by buyers must never be put into HTML as it is, or it could inject its own HTML.
function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// 2026-12-05 -> 05.12.2026.
function formatDate(isoDate) {
  if (!isoDate) return "";   // an order with only workshop places has no date
  const [year, month, day] = isoDate.split("-");
  return `${day}.${month}.${year}.`;
}

// The date of a workshop for e-mails and pages: "05.12.2026." or, while none is set, "biće naknadno objavljen".
function workshopDateText(isoDate) {
  return isoDate ? formatDate(isoDate) : "biće naknadno objavljen";
}

// ---- Email log ----

// Saves one line in the email log. kind: 'owner_new_order', 'pending', 'ready', 'completed' or 'cancelled'
// (orders: give orderId), a workshop kind (see server/lib/workshop-email.js: give workshopId), or
// 'owner_contact_message' (a message from the contact form).
// result: 'sent' (handed to Resend), 'mock' (pretend mode, nothing sent) or 'failed'.
// A problem with the log must never stop an order, so errors here are only printed.
function logEmail({ orderId = null, workshopId = null, kind, recipient, subject, body, result, error = null }) {
  try {
    db.prepare(
      "INSERT INTO emails (order_id, workshop_id, kind, recipient, subject, body, result, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(orderId, workshopId, kind, recipient, subject, body, result, error);
  } catch (err) {
    console.error(`Could not write the email log: ${err.message}`);
  }
}

// ---- Shared e-mail look: dark green header with the logo, then the message ----
// The logo travels inside the email (an inline attachment shown as "cid:logo"), so it needs no website address.
const LOGO_ATTACHMENT = {
  filename: "logo.png",
  content: fs.readFileSync(path.join(__dirname, "..", "..", "images", "logo.png")).toString("base64"),
  content_type: "image/png",
  content_id: "logo",
};

// Wraps the message HTML in the shared layout: green background (same as the website), white text.
// Tables and inline styles are used because email apps ignore most CSS.
function emailLayout(bodyHtml) {
  const green = EMAIL_BG_COLOR;
  // Mail apps often ignore inherited colors and sizes, so every paragraph and table cell carries its own.
  const textStyle = `color:${EMAIL_TEXT_COLOR};font-size:${EMAIL_TEXT_SIZE}px;line-height:1.5;`;
  bodyHtml = bodyHtml
    .replace(/<p>/g, `<p style="margin:0 0 12px;${textStyle}">`)
    .replace(/<td>/g, `<td style="${textStyle}">`);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${green}" style="background:${green};">
  <tr><td align="center" style="padding:24px 16px;">
    <img src="cid:logo" alt="${STUDIO_NAME}" width="${EMAIL_LOGO_WIDTH}" style="display:block;border:0;height:auto;margin:0 auto 16px;">
    <div style="max-width:600px;text-align:left;font-family:Georgia,serif;font-size:${EMAIL_TEXT_SIZE}px;line-height:1.5;color:${EMAIL_TEXT_COLOR};">${bodyHtml}</div>
  </td></tr>
</table>`;
}

// Hands one email to Resend. Throws when Resend refuses it.
async function postToResend(message) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(message),
  });
  if (!response.ok) throw new Error(`Resend refused the email (${response.status}): ${await response.text()}`);
}

// ---- Email to the shop owner: a message from the contact form ----

// Sends the visitor's message to ORDER_NOTIFY_EMAIL and logs it (page "E-mailovi upita" in the admin).
// Throws when it cannot be sent (also logged). "Reply" in your mail app writes to the visitor.
async function sendContactEmail({ name, email, message }) {
  const to = process.env.ORDER_NOTIFY_EMAIL;

  const text = `Ime i prezime: ${name}\nEmail: ${email}\n\n${message}`;
  const html = emailLayout(
    `<h2 style="color:${EMAIL_TEXT_COLOR};margin:0 0 12px;">Nova poruka sa sajta</h2>` +
    `<p><strong>Ime i prezime:</strong> ${escapeHtml(name)}<br><strong>Email:</strong> ${escapeHtml(email)}</p>` +
    `<p>${escapeHtml(message).replace(/\n/g, "<br>")}</p>`
  );
  const subject = `Nova poruka sa sajta: ${name}`;
  const entry = { kind: "owner_contact_message", recipient: to || "(nije podešeno u .env)", subject, body: text };
  try {
    if (!process.env.RESEND_API_KEY || !to) throw new Error("RESEND_API_KEY or ORDER_NOTIFY_EMAIL is missing in .env");
    await postToResend({ from: FROM, to: [to], reply_to: email, subject, text, html, attachments: [LOGO_ATTACHMENT] });
  } catch (err) {
    logEmail({ ...entry, result: "failed", error: err.message });
    throw err;
  }
  logEmail({ ...entry, result: "sent" });
}

// ---- Email to the shop owner: a new order arrived ----

// Link that opens the delivery address in Google Maps (a plain link, no Google account or key needed).
function mapsLink(order) {
  return `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: order.address })}`;
}

// The lines of the email as [label, value, isLink] entries, so the text and HTML versions stay identical.
function orderLines(order, id) {
  const lines = [
    ["Porudžbina br.", `#${id}`],
  ];
  // The cart: one line per product, then the total.
  for (const item of order.items) {
    lines.push([item.workshop_id ? "Radionica" : "Proizvod", `${item.quantity} × ${item.name} (€${item.price})`]);
    if (item.workshop_id && order.workshopDates) lines.push(["Datum radionice", workshopDateText(order.workshopDates[item.workshop_id])]);
  }
  lines.push(["Ukupno", `€${order.total}`]);
  // Who comes to the workshop (can be other people than the buyer).
  (order.participants || []).forEach((p, i) => lines.push([`Učesnik ${i + 1}`, `${p.name} · ${p.email} · ${p.phone}`]));
  if (order.workshopFill) lines.push(["Popunjeno mesta", order.workshopFill]);
  if (order.payment_status === "paid") lines.push(["Plaćanje", "Plaćeno karticom (probno plaćanje)"]);
  if (order.payment_status === "cod") lines.push(["Plaćanje", `Pouzećem: naplatiti €${order.total} pri preuzimanju / dostavi`]);
  lines.push(
    ["Ime i prezime", order.buyer_name],
    ["Email", order.buyer_email],
    ["Telefon", order.buyer_phone]
  );
  if (order.delivery !== "radionica") lines.push(["Preuzimanje / dostava", order.delivery === "dostava" ? "Dostava" : "Lično preuzimanje"]);
  if (order.address) {
    lines.push(["Adresa za dostavu", order.address]);
    lines.push(["Google Maps", mapsLink(order), true]);   // true = shown as a clickable link
  }
  if (order.wanted_date) lines.push(["Željeni datum", formatDate(order.wanted_date)]);
  return lines;
}

// Sends the email. Resolves when Resend accepted it; throws when it did not. Either way it is logged.
async function sendOrderEmail(order, id) {
  const lines = orderLines(order, id);
  const text = lines.map(([label, value]) => `${label}: ${value}`).join("\n");
  const html = emailLayout(
    `<h2 style="color:${EMAIL_TEXT_COLOR};margin:0 0 12px;">Nova porudžbina</h2><table cellpadding="4" style="color:${EMAIL_TEXT_COLOR};">` +
    lines.map(([label, value, isLink]) => {
      const cell = isLink ? `<a href="${escapeHtml(value)}" style="color:${EMAIL_LINK_COLOR};">Otvori u Google Maps</a>` : escapeHtml(value);
      return `<tr><td><strong>${escapeHtml(label)}</strong></td><td>${cell}</td></tr>`;
    }).join("") +
    "</table>"
  );
  const subject = `Nova porudžbina #${id}: ${order.product}`;

  const to = process.env.ORDER_NOTIFY_EMAIL;
  const entry = { orderId: id, kind: "owner_new_order", recipient: to || "(nije podešeno u .env)", subject, body: text };
  try {
    if (!process.env.RESEND_API_KEY || !to) throw new Error("RESEND_API_KEY or ORDER_NOTIFY_EMAIL is missing in .env");
    await postToResend({
      from: FROM,
      to: [to],
      reply_to: order.buyer_email,   // pressing "Reply" in your mail app writes to the buyer
      subject,
      text,
      html,
      attachments: [LOGO_ATTACHMENT],
    });
  } catch (err) {
    logEmail({ ...entry, result: "failed", error: err.message });
    throw err;
  }
  logEmail({ ...entry, result: "sent" });
}

// ---- Emails to the BUYER, one for each order status ----
//   pending (order received), ready, completed (with a request for a review), cancelled.
// Sending to buyers needs a verified domain. Until you have one, leave BUYER_EMAIL_FROM out of .env:
// the email is then only PRETENDED: it appears in the email log (result "mock") and nothing is sent.
// Once your domain is verified in Resend, add to .env, for example:
//   BUYER_EMAIL_FROM=Jasna Creative Studio <narudzbine@yourdomain.rs>
// and the same code sends real emails.

// The wording of each email: { subject, lines }. Edit the texts here.
function statusMessage(order, status) {
  const pickup = order.delivery === "preuzimanje";
  const when = formatDate(order.wanted_date);
  const where = pickup ? "Lično preuzimanje" : `Dostava na adresu: ${order.address}`;
  const about = `Porudžbina #${order.id} (${order.product})`;

  const messages = {
    pending: {
      subject: `Primili smo vašu porudžbinu (#${order.id})`,
      lines: [
        "Hvala vam na porudžbini! Uspešno smo je primili.",
        "",
        `${about}`,
        ...(order.delivery === "radionica" ? [] : [`${where}`, `Željeni datum: ${when}`]),
        // Everyone signed up for a workshop, with the details typed in the form.
        ...(order.participants?.length
          ? ["", "Prijavljene osobe na radionici:", ...order.participants.map((p, i) => `${i + 1}. ${p.name} · ${p.email} · ${p.phone}`)]
          : []),
        ...(order.payment_status === "paid" ? ["Plaćanje je uspešno primljeno."] : []),
        ...(order.payment_status === "cod" ? [
          "Način plaćanja: pouzećem.",
          `Iznos za plaćanje: €${order.total}`,
          `Porudžbinu plaćate gotovinom ${pickup ? "pri preuzimanju" : "kuriru pri isporuci"}${order.items?.some((i) => i.workshop_id) ? " (radionicu na licu mesta)" : ""}. Molimo vas da pripremite tačan iznos.`,
        ] : []),
        "",
        // Products: told when ready. Workshop places: told the workshop details. A mixed order gets both.
        ...(order.delivery !== "radionica" ? ["Obavestićemo vas čim porudžbina bude spremna."] : []),
        ...(order.workshopDates ? Object.values(order.workshopDates).map((date) => `Datum radionice: ${workshopDateText(date)}`) : []),
        ...(order.participants?.length ? ["Uskoro ćemo vam se javiti sa svim detaljima radionice."] : []),
      ],
    },
    ready: {
      subject: `Vaša porudžbina je spremna (#${order.id})`,
      lines: [
        `Vaša porudžbina #${order.id} (${order.product}) je spremna!`,
        pickup
          ? `Možete je preuzeti dana ${when}.`
          : `Isporučićemo je dana ${when} na adresu: ${order.address}.`,
      ],
    },
    completed: {
      subject: `Vaša porudžbina je završena (#${order.id})`,
      lines: [
        `Vaša porudžbina #${order.id} (${order.product}) je ${pickup ? "preuzeta" : "isporučena"} i time zatvorena.`,
        "",
        "Zahvaljujemo vam se na ukazanom poverenju i nadamo se da ste zadovoljni.",
        "Bićemo vam zahvalni ako nam odgovorite na ovaj mejl i podelite svoje utiske, bilo pozitivne ili negativne. Vaše mišljenje nam mnogo znači.",
      ],
    },
    cancelled: {
      subject: `Vaša porudžbina je otkazana (#${order.id})`,
      lines: [
        `Vaša porudžbina #${order.id} (${order.product}) je otkazana.`,
        ...(order.payment_status === "expired" ? ["Porudžbina nije plaćena."] : []),
        ...(order.payment_status === "refunded" ? [refundLine(order)] : []),
      ],
    },
  };
  return messages[status];
}

// The refund sentence of the "cancelled" e-mail. refund_now / refunded_before are set by the admin cancel (see server/lib/order-actions.js):
// when single workshop places were refunded before, only the rest is mentioned.
function refundLine(order) {
  if (order.refund_now > 0 && order.refunded_before > 0) {
    return `Vraćamo vam i preostali iznos od €${order.refund_now} (€${order.refunded_before} vam je ranije vraćeno za otkazano mesto na radionici).`;
  }
  if (order.refund_now > 0) return `Uplaćeni iznos od €${order.refund_now} vam se vraća.`;
  return "Uplaćeni iznos vam se vraća.";
}

// Emails the buyer about their order. status: "pending", "ready", "completed" or "cancelled".
// Returns "sent" (handed to Resend) or "mock" (pretend mode). Either way it is logged; a failure is logged and thrown.
async function sendOrderStatusEmail(order, status) {
  const message = statusMessage(order, status);
  if (!message) throw new Error(`No email text for status "${status}"`);

  const lines = [
    `Zdravo ${order.buyer_name},`,
    "",
    ...message.lines,
    "",
    "Ako imate bilo kakvo pitanje, samo odgovorite na ovaj mejl.",
    "",
    STUDIO_NAME,
  ];
  const text = lines.join("\n");
  const html = emailLayout(lines.map((line) => (line ? `<p>${escapeHtml(line)}</p>` : "")).join(""));
  const entry = { orderId: order.id, kind: status, recipient: order.buyer_email, subject: message.subject, body: text };

  const from = process.env.BUYER_EMAIL_FROM;
  if (!from) {
    logEmail({ ...entry, result: "mock" });
    return "mock";
  }

  try {
    await postToResend({
      from,
      to: [order.buyer_email],
      reply_to: process.env.ORDER_NOTIFY_EMAIL,   // the buyer's reply reaches you
      subject: message.subject,
      text,
      html,
      attachments: [LOGO_ATTACHMENT],
    });
  } catch (err) {
    logEmail({ ...entry, result: "failed", error: err.message });
    throw err;
  }
  logEmail({ ...entry, result: "sent" });
  return "sent";
}

module.exports = {
  sendOrderEmail, sendOrderStatusEmail, sendContactEmail,
  // shared with server/lib/workshop-email.js
  logEmail, postToResend, emailLayout, LOGO_ATTACHMENT, escapeHtml, workshopDateText, FROM,
};
