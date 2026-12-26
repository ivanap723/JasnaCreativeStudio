// E-mails about workshop signups: one to every person who applied, naming everyone who applied together.
// The owner gets ONE e-mail for the whole order ("Nova porudžbina", server/lib/email.js) that lists all the people,
// so there is no separate owner e-mail here. Every e-mail is logged with the workshop id.
// Buyer e-mails are only pretended ("mock") until BUYER_EMAIL_FROM is set, same as for orders (see server/lib/email.js).
const { STUDIO_NAME } = require("./config");
const { logEmail, postToResend, emailLayout, emailHeading, detailsTable, detailsText, paragraphsHtml, workshopDateText } = require("./email");

// people: the persons to e-mail; allPeople: everyone signed up together in the order (named in each e-mail).
// outcome: "accepted" (there was a free place) or "full" (no places left; the person is told so).
// payOnSite: the order is paid in person, not online (the e-mails say so).
async function sendWorkshopEmails({ workshopId, workshop, people, allPeople = people, outcome = "accepted", payOnSite = false, date = null }) {
  await Promise.all(people.map((person) => sendToPerson({ workshopId, workshop, person, people: allPeople, outcome, payOnSite, date })));
}


// ---- To the person who applied. The wording is here: edit the texts as you like. ----
async function sendToPerson({ workshopId, workshop, person, people, outcome, payOnSite, date }) {
  const accepted = outcome === "accepted";
  const subject = accepted ? "Primili smo vašu prijavu za radionicu" : "Radionica je popunjena";
  // The facts as a table (like the order cards in the admin); the lines are the message around it.
  const rows = accepted ? [
    ["Radionica", workshop.title],
    ["Datum radionice", workshopDateText(date)],
    people.length > 1 ? ["Prijavljene osobe", people.map((p) => p.name).join("\n")] : null,
    payOnSite ? ["Kotizacija", `€${workshop.price} po osobi, plaća se lično, gotovinom, na radionici`] : null,
  ] : [];
  const lines = [
    `Zdravo ${person.name},`,
    "",
    ...(accepted
      ? [
          `Hvala vam na prijavi! Vaš zahtev za radionicu "${workshop.title}" je prihvaćen.`,
          ...(payOnSite ? ["Molimo vas da pripremite tačan iznos."] : []),
          "",
          "Uskoro ćemo vam se javiti sa svim detaljima.",
        ]
      : [
          `Hvala vam na interesovanju za radionicu "${workshop.title}".`,
          "Nažalost, sva mesta su trenutno popunjena, pa vašu prijavu nismo mogli da prihvatimo.",
          "",
          "Zabeležili smo vaše interesovanje. Ako se oslobodi mesto ili organizujemo novi termin, javićemo vam se.",
        ]),
    "",
    "Ako imate bilo kakvo pitanje, samo odgovorite na ovaj mejl.",
    "",
    STUDIO_NAME,
  ];
  const text = rows.length ? [...lines.slice(0, 3), detailsText(rows), ...lines.slice(3)].join("\n") : lines.join("\n");
  const html = emailLayout(
    emailHeading(accepted ? "Prijava je primljena" : "Radionica je popunjena") +
    paragraphsHtml(lines.slice(0, 3)) + (rows.length ? detailsTable(rows) : "") + paragraphsHtml(lines.slice(3, -2))
  );
  const entry = {
    workshopId, kind: accepted ? "workshop_accepted" : "workshop_full",
    recipient: person.email, subject, body: text,
  };

  const from = process.env.BUYER_EMAIL_FROM;
  if (!from) {
    logEmail({ ...entry, result: "mock" });   // pretend mode: only recorded in the log
    return;
  }
  try {
    await postToResend({
      from, to: [person.email], reply_to: process.env.ORDER_NOTIFY_EMAIL, subject, text, html,
    });
    logEmail({ ...entry, result: "sent" });
  } catch (err) {
    logEmail({ ...entry, result: "failed", error: err.message });
    console.error(`Workshop ${workshopId}: e-mail to participant not sent. ${err.message}`);
  }
}

// ---- To a person you removed from the list of applied people (admin page "Radionice") ----
// refund: euros given back to the card of the order (0 = nothing was paid online).
async function sendCancellationEmail({ workshopId, workshop, person, refund = 0 }) {
  const subject = "Vaša prijava za radionicu je otkazana";
  const lines = [
    `Zdravo ${person.name},`,
    "",
    `Vaša prijava za radionicu "${workshop.title}" je otkazana, a vaše mesto je oslobođeno.`,
    refund > 0
      ? `Iznos od €${refund} vraćen je na karticu kojom je porudžbina plaćena (može proći nekoliko dana da se vidi na računu).`
      : "Ako ste nešto uplatili, javićemo vam se u vezi povraćaja novca.",
    "",
    "Ako imate bilo kakvo pitanje, samo odgovorite na ovaj mejl.",
    "",
    STUDIO_NAME,
  ];
  const text = lines.join("\n");
  const html = emailLayout(emailHeading("Prijava je otkazana") + paragraphsHtml(lines.slice(0, -2)));
  const entry = { workshopId, kind: "workshop_cancelled", recipient: person.email, subject, body: text };

  const from = process.env.BUYER_EMAIL_FROM;
  if (!from) {
    logEmail({ ...entry, result: "mock" });   // pretend mode: only recorded in the log
    return;
  }
  try {
    await postToResend({ from, to: [person.email], reply_to: process.env.ORDER_NOTIFY_EMAIL, subject, text, html });
    logEmail({ ...entry, result: "sent" });
  } catch (err) {
    logEmail({ ...entry, result: "failed", error: err.message });
    console.error(`Workshop ${workshopId}: cancellation e-mail not sent. ${err.message}`);
  }
}

// ---- To the buyer (who paid by card) when ONE person of their order was removed and the price of that place is refunded ----
async function sendBuyerPlaceRemovedEmail({ workshopId, workshop, buyer, person, refund }) {
  const subject = "Mesto na radionici je otkazano, novac je vraćen";
  const lines = [
    `Zdravo ${buyer.name},`,
    "",
    `Prijava osobe ${person.name} za radionicu "${workshop.title}" iz vaše porudžbine #${buyer.orderId} je otkazana, a mesto je oslobođeno.`,
    `Iznos od €${refund} vraćen je na karticu kojom je porudžbina plaćena (može proći nekoliko dana da se vidi na računu).`,
    "",
    "Ako imate bilo kakvo pitanje, samo odgovorite na ovaj mejl.",
    "",
    STUDIO_NAME,
  ];
  const text = lines.join("\n");
  const html = emailLayout(emailHeading("Mesto je otkazano, novac je vraćen") + paragraphsHtml(lines.slice(0, -2)));
  const entry = { workshopId, kind: "workshop_cancelled", recipient: buyer.email, subject, body: text };

  const from = process.env.BUYER_EMAIL_FROM;
  if (!from) {
    logEmail({ ...entry, result: "mock" });   // pretend mode: only recorded in the log
    return;
  }
  try {
    await postToResend({ from, to: [buyer.email], reply_to: process.env.ORDER_NOTIFY_EMAIL, subject, text, html });
    logEmail({ ...entry, result: "sent" });
  } catch (err) {
    logEmail({ ...entry, result: "failed", error: err.message });
    console.error(`Workshop ${workshopId}: e-mail to the buyer not sent. ${err.message}`);
  }
}

module.exports = { sendWorkshopEmails, sendCancellationEmail, sendBuyerPlaceRemovedEmail };
