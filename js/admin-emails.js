// Admin pages "E-mailovi porudžbina", "E-mailovi radionica" and "E-mailovi upita": the log of every e-mail the server sent (or pretended to send).
// Both pages use this file; <body data-email-scope="orders|workshops|inquiries"> tells which e-mails to show.
const KIND_LABELS = {
  owner_new_order: "Nova porudžbina (vama)",
  pending: "Porudžbina primljena (kupcu)",
  ready: "Porudžbina spremna (kupcu)",
  completed: "Porudžbina dostavljena (kupcu)",
  cancelled: "Porudžbina otkazana (kupcu)",
  owner_workshop_signup: "Nova prijava na radionicu (vama)",
  owner_workshop_full: "Pokušaj prijave, nema mesta (vama)",
  workshop_accepted: "Prijava primljena (polazniku)",
  workshop_full: "Nema mesta (polazniku)",
  workshop_cancelled: "Prijava otkazana (polazniku)",
  owner_contact_message: "Nova poruka sa kontakt strane (vama)",
  product_available: "Proizvod ponovo dostupan (kupcu)",
  workshop_available: "Radionica ponovo dostupna (polazniku)",
};
const RESULT_LABELS = { sent: "Poslat", mock: "Nije poslat (probni režim)", failed: "Nije poslat (greška)" };

const scope = document.body.dataset.emailScope;
// The kinds of e-mail that appear on each page (for the "Vrsta e-maila" filter).
const SCOPE_KINDS = {
  orders: ["owner_new_order", "pending", "ready", "completed", "cancelled", "product_available"],
  workshops: ["owner_workshop_signup", "owner_workshop_full", "workshop_accepted", "workshop_full", "workshop_cancelled", "workshop_available"],
  inquiries: ["owner_contact_message"],
};
const emailList = document.getElementById("email-list");
const periodFilter = document.getElementById("period-filter");
const resultFilter = document.getElementById("result-filter");
const orderFilter = document.getElementById("order-filter");         // only on the orders page
const workshopFilter = document.getElementById("workshop-filter");   // only on the workshops page
const addressFilter = document.getElementById("address-filter");
const kindFilter = document.getElementById("kind-filter");   // not on the inquiries page (only one kind there)
const emailCount = document.getElementById("email-count");

if (kindFilter) kindFilter.append(...SCOPE_KINDS[scope].map((kind) => new Option(KIND_LABELS[kind], kind)));

let emails = [];

function emailHtml(email) {
  const about = email.order_id ? ` · #${email.order_id}` : email.workshop_id ? ` · ${email.workshop_id}` : "";
  return `
    <details class="card email-card">
      <summary>
        <span class="email-time">${formatUtcTime(email.created_at)}</span>
        <span class="email-kind">${escapeHtml(KIND_LABELS[email.kind] || email.kind)}${escapeHtml(about)}</span>
        <span class="email-to">${escapeHtml(email.recipient)}</span>
        <span class="order-status email-result-${escapeHtml(email.result)}">${escapeHtml(RESULT_LABELS[email.result] || email.result)}</span>
      </summary>
      <p class="email-subject"><strong>Naslov:</strong> ${escapeHtml(email.subject)}</p>
      ${email.error ? `<p class="email-error"><strong>Greška:</strong> ${escapeHtml(email.error)}</p>` : ""}
      <pre class="email-body">${escapeHtml(email.body)}</pre>
    </details>`;
}

function renderEmails() {
  const result = resultFilter.value;
  const orderId = orderFilter ? Number(orderFilter.value) : 0;
  const workshopId = workshopFilter ? workshopFilter.value : "";
  const address = addressFilter.value.trim().toLowerCase();
  // The address is looked for in the recipient and in the text (e-mails to you contain the buyer's address).
  const shown = emails.filter((e) =>
    (!result || e.result === result) &&
    (!kindFilter || !kindFilter.value || e.kind === kindFilter.value) &&
    (!orderId || e.order_id === orderId) &&
    (!workshopId || e.workshop_id === workshopId) &&
    (!address || e.recipient.toLowerCase().includes(address) || e.body.toLowerCase().includes(address)));
  emailCount.textContent = `Prikazano e-mailova: ${shown.length}`;
  emailList.innerHTML = shown.length ? shown.map(emailHtml).join("") : '<p class="muted">Nema e-mailova.</p>';
}

// The workshop filter offers the workshops that appear in the loaded e-mails.
function fillWorkshopFilter() {
  if (!workshopFilter) return;
  const chosen = workshopFilter.value;
  const ids = [...new Set(emails.map((e) => e.workshop_id).filter(Boolean))];
  workshopFilter.replaceChildren(new Option("Sve radionice", ""), ...ids.map((id) => new Option(id, id)));
  workshopFilter.value = ids.includes(chosen) ? chosen : "";
}

async function loadEmails() {
  emails = await adminRequest(`/api/admin/emails?scope=${scope}&days=${periodFilter.value}`);
  fillWorkshopFilter();
  renderEmails();
}

periodFilter.addEventListener("change", () => loadEmails().catch(() => { showAdminMessage("Nije moguće učitati e-mailove.", "error"); }));
resultFilter.addEventListener("change", renderEmails);
if (kindFilter) kindFilter.addEventListener("change", renderEmails);
addressFilter.addEventListener("input", renderEmails);
if (orderFilter) orderFilter.addEventListener("input", renderEmails);
if (workshopFilter) workshopFilter.addEventListener("change", renderEmails);

loadEmails().catch(() => { showAdminMessage("Nije moguće učitati e-mailove.", "error"); });
