// Sends emails through Resend (https://resend.com) and keeps a log of every email in the database
// (table "emails", shown in the admin page "Emailovi").
// Settings come from the .env file: RESEND_API_KEY, ORDER_NOTIFY_EMAIL and (later) BUYER_EMAIL_FROM.
const db = require("./db");
const { STUDIO_NAME, EMAIL_BG_COLOR, EMAIL_CARD_COLOR, EMAIL_BORDER_COLOR, EMAIL_TEXT_COLOR, EMAIL_LINK_COLOR, EMAIL_TEXT_SIZE } = require("./config");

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

// ---- Shared e-mail look: the website's peach-cream page, a script heading, then the message and a details card ----
// Fonts: mail apps cannot load web fonts, so the website's fonts are followed by close system ones.
const HEADING_FONT = `'Dancing Script','Segoe Script','Brush Script MT',cursive`;
const BODY_FONT = `Nunito,'Segoe UI',Helvetica,Arial,sans-serif`;

// A big script heading, like the page titles of the website.
function emailHeading(text) {
  return `<h2 style="margin:0 0 16px;font-family:${HEADING_FONT};font-size:34px;line-height:1.2;font-weight:700;color:${EMAIL_TEXT_COLOR};">${escapeHtml(text)}</h2>`;
}

// A table of rows like the order cards in the admin: a bold label on the left, the value on the right,
// a thin line between the rows. rows: [label, value, isLink] (the same entries as orderLines; null rows are skipped).
// A value may hold several lines ("\n"); with isLink the value is a web address shown as a link named by the 4th entry.
function detailsTable(rows) {
  const cellStyle = `padding:10px 14px;border-top:1px solid ${EMAIL_BORDER_COLOR};vertical-align:top;font-family:${BODY_FONT};font-size:${EMAIL_TEXT_SIZE}px;line-height:1.5;color:${EMAIL_TEXT_COLOR};`;
  const body = rows.filter(Boolean).map(([label, value, isLink, linkText], i) => {
    const edge = i === 0 ? "border-top:0;" : "";
    const cell = isLink
      ? `<a href="${escapeHtml(value)}" style="color:${EMAIL_LINK_COLOR};">${escapeHtml(linkText || value)}</a>`
      : escapeHtml(value).replace(/\n/g, "<br>");
    return `<tr><td width="38%" style="${cellStyle}${edge}font-weight:700;">${escapeHtml(label)}</td><td style="${cellStyle}${edge}">${cell}</td></tr>`;
  }).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${EMAIL_CARD_COLOR}" style="background:${EMAIL_CARD_COLOR};border:1px solid ${EMAIL_BORDER_COLOR};border-radius:12px;border-collapse:separate;margin:0 0 16px;">${body}</table>`;
}

// The text version of the same rows.
function detailsText(rows) {
  return rows.filter(Boolean).map(([label, value]) => `${label}: ${value}`).join("\n");
}

// The e-mail of paragraphs (and an optional details table), used by every e-mail to a person:
// greeting lines like "Zdravo ...", then paragraphs; an empty string in lines is a gap. The details come after the text.
function paragraphsHtml(lines) {
  return lines.map((line) => (line ? `<p>${escapeHtml(line)}</p>` : "")).join("");
}

// Wraps the message HTML in the shared layout. Tables and inline styles are used because email apps ignore most CSS.
function emailLayout(bodyHtml) {
  // Mail apps often ignore inherited colors and sizes, so every paragraph carries its own.
  const textStyle = `margin:0 0 12px;font-family:${BODY_FONT};color:${EMAIL_TEXT_COLOR};font-size:${EMAIL_TEXT_SIZE}px;line-height:1.6;`;
  bodyHtml = bodyHtml.replace(/<p>/g, `<p style="${textStyle}">`);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${EMAIL_BG_COLOR}" style="background:${EMAIL_BG_COLOR};">
  <tr><td align="center" style="padding:28px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;"><tr><td style="text-align:left;font-family:${BODY_FONT};font-size:${EMAIL_TEXT_SIZE}px;line-height:1.6;color:${EMAIL_TEXT_COLOR};">${bodyHtml}</td></tr></table>
    <p style="margin:12px 0 0;font-family:${HEADING_FONT};font-size:22px;color:${EMAIL_LINK_COLOR};">${escapeHtml(STUDIO_NAME)}</p>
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
    emailHeading("Nova poruka sa sajta") +
    detailsTable([["Ime i prezime", name], ["Email", email], ["Poruka", message]])
  );
  const subject = `Nova poruka sa sajta: ${name}`;
  const entry = { kind: "owner_contact_message", recipient: to || "(nije podešeno u .env)", subject, body: text };
  try {
    if (!process.env.RESEND_API_KEY || !to) throw new Error("RESEND_API_KEY or ORDER_NOTIFY_EMAIL is missing in .env");
    await postToResend({ from: FROM, to: [to], reply_to: email, subject, text, html });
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
  const text = detailsText(lines);
  const html = emailLayout(emailHeading("Nova porudžbina") + detailsTable(lines.map(([label, value, isLink]) => [label, value, isLink, "Otvori u Google Maps"])));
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

// The order details shown as a table in every buyer e-mail (same facts as the order card in the admin).
function buyerRows(order, status) {
  const pickup = order.delivery === "preuzimanje";
  const rows = [["Porudžbina br.", `#${order.id}`]];
  rows.push(["Stavke", order.items?.length
    ? order.items.map((item) => `${item.quantity} × ${item.name} (€${item.price})`).join("\n")
    : order.product]);
  if (order.total != null) rows.push(["Ukupno", `€${order.total}`]);
  if (status === "pending") {
    if (order.payment_status === "paid") rows.push(["Plaćanje", "Plaćeno karticom"]);
    if (order.payment_status === "cod") rows.push(["Plaćanje", `Pouzećem: €${order.total} ${pickup ? "pri preuzimanju" : "kuriru pri isporuci"}`]);
  }
  if (order.delivery !== "radionica") {
    rows.push(["Preuzimanje / dostava", pickup ? "Lično preuzimanje" : "Dostava"]);
    if (!pickup && order.address) rows.push(["Adresa", order.address]);
    if (order.wanted_date) rows.push(["Željeni datum", formatDate(order.wanted_date)]);
  }
  if (order.workshopDates) Object.values(order.workshopDates).forEach((date) => rows.push(["Datum radionice", workshopDateText(date)]));
  (order.participants || []).forEach((p, i) => rows.push([`Učesnik ${i + 1}`, `${p.name}\n${p.email}\n${p.phone}`]));
  return rows;
}

// The wording of each email: { subject, lines (the message), rows (the details table, see buyerRows) }. Edit the texts here.
function statusMessage(order, status) {
  const pickup = order.delivery === "preuzimanje";
  const when = formatDate(order.wanted_date);
  const rows = buyerRows(order, status);

  const messages = {
    pending: {
      subject: `Primili smo vašu porudžbinu (#${order.id})`,
      heading: "Porudžbina je primljena",
      lines: [
        "Hvala vam na porudžbini! Uspešno smo je primili.",
        ...(order.payment_status === "paid" ? ["Plaćanje je uspešno primljeno."] : []),
        ...(order.payment_status === "cod" ? [
          `Porudžbinu plaćate gotovinom ${pickup ? "pri preuzimanju" : "kuriru pri isporuci"}${order.items?.some((i) => i.workshop_id) ? " (radionicu na licu mesta)" : ""}. Molimo vas da pripremite tačan iznos.`,
        ] : []),
        // Products: told when ready. Workshop places: told the workshop details. A mixed order gets both.
        ...(order.delivery !== "radionica" ? ["Obavestićemo vas čim porudžbina bude spremna."] : []),
        ...(order.participants?.length ? ["Uskoro ćemo vam se javiti sa svim detaljima radionice."] : []),
      ],
      rows,
    },
    ready: {
      subject: `Vaša porudžbina je spremna (#${order.id})`,
      heading: "Porudžbina je spremna",
      lines: [
        "Vaša porudžbina je spremna!",
        pickup ? `Možete je preuzeti dana ${when}.` : `Isporučićemo je dana ${when} na adresu: ${order.address}.`,
      ],
      rows,
    },
    completed: {
      subject: `Vaša porudžbina je završena (#${order.id})`,
      heading: "Porudžbina je završena",
      lines: [
        `Vaša porudžbina je ${pickup ? "preuzeta" : "isporučena"} i time zatvorena.`,
        "Zahvaljujemo vam se na ukazanom poverenju i nadamo se da ste zadovoljni.",
        "Bićemo vam zahvalni ako nam odgovorite na ovaj mejl i podelite svoje utiske, bilo pozitivne ili negativne. Vaše mišljenje nam mnogo znači.",
      ],
      rows,
    },
    cancelled: {
      subject: `Vaša porudžbina je otkazana (#${order.id})`,
      heading: "Porudžbina je otkazana",
      lines: [
        "Vaša porudžbina je otkazana.",
        ...(order.payment_status === "expired" ? ["Porudžbina nije plaćena."] : []),
        ...(order.payment_status === "refunded" ? [refundLine(order)] : []),
      ],
      rows,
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

  const closing = ["Ako imate bilo kakvo pitanje, samo odgovorite na ovaj mejl."];
  const greeting = `Zdravo ${order.buyer_name},`;
  const text = [greeting, "", ...message.lines, "", detailsText(message.rows), "", ...closing, "", STUDIO_NAME].join("\n");
  const html = emailLayout(
    emailHeading(message.heading) + paragraphsHtml([greeting, ...message.lines]) +
    detailsTable(message.rows) + paragraphsHtml(closing)
  );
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
  logEmail, postToResend, emailLayout, emailHeading, detailsTable, detailsText, paragraphsHtml, escapeHtml, workshopDateText, FROM,
};
