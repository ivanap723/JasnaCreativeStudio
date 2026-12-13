// Admin page "Porudžbine": a kanban board. Every order is a card in the lane of its status;
// drag a card to another lane (or use its buttons) to change the status.
const STATUS_LABELS = { pending: "Poručeno", ready: "Spremno", completed: "Dostavljeno", cancelled: "Otkazano" };
// How the payment of an order is shown on its card (see server/routes/payment.js). Old orders have no online payment.
const PAYMENT_LABELS = {
  none: "Bez online plaćanja", unpaid: "Čeka plaćanje", failed: "Kartica odbijena", paid: "Plaćeno", cod: "Plaća se pouzećem / lično",
  expired: "Nije plaćeno (otkazano)", refunded: "Uplata vraćena",
};
const LANES = ["pending", "ready", "completed", "cancelled"];   // left to right

// Buttons shown for each status: [new status, button text]. Mirrors ALLOWED_STATUS_CHANGES in server/routes/admin.js.
const STATUS_ACTIONS = {
  pending: [["ready", "Označi kao spremnu"], ["cancelled", "Otkaži"]],
  ready: [["completed", "Označi kao dostavljenu"], ["pending", "Vrati u poručene"], ["cancelled", "Otkaži"]],
  completed: [],
  cancelled: [],
};

const board = document.getElementById("board");

let orders = [];
let dragged = null;      // the order being dragged right now

// The buttons an order has. An order that is not paid yet cannot be marked as ready.
function actionsOf(order) {
  const unpaid = ["unpaid", "failed"].includes(order.payment_status);
  // An order with only workshop places is finished once paid, but it can still be cancelled (refund, the place is free again).
  if (order.delivery === "radionica" && order.status === "completed") return [["cancelled", "Otkaži (vrati uplatu)"]];
  return (STATUS_ACTIONS[order.status] || []).filter(([status]) => !(unpaid && status === "ready"));
}

// Can an order go to another status? (the server checks again)
function canMove(order, to) {
  return actionsOf(order).some(([status]) => status === to);
}

// 2026-12-05 -> 05.12.2026.
function formatDate(isoDate) {
  const [year, month, day] = isoDate.split("-");
  return `${day}.${month}.${year}.`;
}

// One line of the order. A removed workshop place is crossed out; an open one has a button to remove it (server/routes/admin.js).
function itemHtml(item, order) {
  const text = `${item.workshop_id ? "Radionica: " : ""}${item.quantity} × ${escapeHtml(item.name)} (€${item.price})`;
  if (item.cancelled) return `<s>${text}</s> (otkazano)`;
  if (!item.workshop_id || order.status === "cancelled") return text;
  return `${text} <button class="button" type="button" data-order="${order.id}" data-remove-workshop="${escapeHtml(item.workshop_id)}" data-name="${escapeHtml(item.name)}">Ukloni mesto</button>`;
}

function orderHtml(order) {
  const rows = [
    // Only orders from before products became plain have colors and a base.
    order.items.length ? ["Stavke", order.items.map((item) => itemHtml(item, order)).join("<br>")] : null,
    order.items.length ? ["Ukupno", `€${Math.round(order.total * 100) / 100}`] : null,
    order.colors ? ["Boje detalja", escapeHtml(order.colors.split(",").join(", "))] : null,
    order.base ? ["Osnova", escapeHtml(order.base)] : null,
    ["Status", escapeHtml(STATUS_LABELS[order.status] || order.status)],
    ["Način plaćanja", order.payment_status === "none" ? "—" : order.payment_status === "cod" ? "Pouzećem / lično" : "Karticom"],
    ["Plaćanje", `<span class="order-status pay-${order.payment_status}">${escapeHtml(PAYMENT_LABELS[order.payment_status] || order.payment_status)}</span>`],
    order.paid_at ? ["Plaćeno u", formatUtcTime(order.paid_at)] : null,
    order.refunded_amount > 0 ? ["Vraćeno na karticu", `€${order.refunded_amount}`] : null,
    ["Kupac", escapeHtml(order.buyer_name)],
    ["Email", `<a href="mailto:${escapeHtml(order.buyer_email)}">${escapeHtml(order.buyer_email)}</a>`],
    ["Telefon", `<a href="tel:${escapeHtml(order.buyer_phone)}">${escapeHtml(order.buyer_phone)}</a>`],
    ["Preuzimanje / dostava", order.delivery === "dostava" ? "Dostava" : order.delivery === "radionica" ? "Samo radionica (bez preuzimanja)" : "Lično preuzimanje"],
    order.address ? ["Adresa", `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.address)}" target="_blank" rel="noopener">${escapeHtml(order.address)}</a>`] : null,
    order.wanted_date ? ["Željeni datum", formatDate(order.wanted_date)] : null,
    ["Poručeno", formatUtcTime(order.created_at)],
  ].filter(Boolean);

  const actions = actionsOf(order);
  const buttons = actions
    .map(([newStatus, text]) =>
      `<button class="button" type="button" data-id="${order.id}" data-status="${newStatus}">${text}</button>`)
    .join("");

  // Completed and cancelled orders are final, so their cards cannot be dragged.
  return `
    <article class="card order-card order-card-${order.status}" id="order-${order.id}" data-id="${order.id}"${actions.length ? ' draggable="true"' : ""}>
      <h4 class="card-title">#${order.id} ${escapeHtml(order.product)}</h4>
      <dl class="order-info">
        ${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join("")}
      </dl>
      ${buttons ? `<div class="button-row">${buttons}</div>` : ""}
    </article>`;
}

// ---- Filters: a search text, "Sadrži" (an order that contains a certain product or workshop) and "Plaćanje" (the payment tag) ----
const searchFilter = document.getElementById("search-filter");
const itemFilter = document.getElementById("item-filter");
const paymentFilter = document.getElementById("payment-filter");
// "Plaćanje" lists the same tags as the cards show (PAYMENT_LABELS).
paymentFilter.innerHTML += Object.entries(PAYMENT_LABELS).map(([status, label]) => `<option value="${status}">${label}</option>`).join("");

// Lower case without accents (č = c, đ = d), so "cvece" finds "Cveće".
function plain(text) {
  return String(text ?? "").toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function orderMatches(order) {
  if (itemFilter.value && !order.items.some((item) => item.name === itemFilter.value)) return false;
  if (paymentFilter.value && order.payment_status !== paymentFilter.value) return false;
  const term = plain(searchFilter.value.trim());
  if (!term) return true;
  const text = [order.id, order.product, order.buyer_name, order.buyer_email, order.buyer_phone, order.address, order.colors, order.base,
    ...order.items.map((item) => item.name)].map(plain).join(" ");
  return text.includes(term);
}

// Fills "Sadrži" with every product and workshop found in the orders (keeps the current choice if it is still there).
function fillItemFilter() {
  const names = (isWorkshop) => [...new Set(orders.flatMap((order) => order.items).filter((item) => !!item.workshop_id === isWorkshop).map((item) => item.name))]
    .sort((a, b) => a.localeCompare(b, "sr"));
  const group = (label, list) => (list.length ? `<optgroup label="${label}">${list.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("")}</optgroup>` : "");
  const chosen = itemFilter.value;
  itemFilter.innerHTML = `<option value="">Sve</option>${group("Proizvodi", names(false))}${group("Radionice", names(true))}`;
  itemFilter.value = chosen;   // stays "" (Sve) when the chosen item is no longer in any order
}

function renderOrders() {
  const shown = orders.filter(orderMatches);
  document.getElementById("filter-info").textContent = shown.length < orders.length ? `Prikazano ${shown.length} od ${orders.length} porudžbina.` : "";
  board.innerHTML = LANES.map((status) => {
    const inLane = shown.filter((order) => order.status === status);
    return `
      <section class="lane lane-${status}" data-status="${status}" aria-label="${STATUS_LABELS[status]}">
        <h3 class="lane-title">${STATUS_LABELS[status]} <span class="lane-count">${inLane.length}</span></h3>
        <div class="lane-cards">${inLane.map(orderHtml).join("") || '<p class="muted">Nema porudžbina.</p>'}</div>
      </section>`;
  }).join("");
}

async function loadOrders() {
  orders = await adminRequest("/api/admin/orders");
  fillItemFilter();
  renderOrders();
  showLinkedOrder();
}

// A link like admin-orders.html#order-12 (from the analysis page) scrolls to that card and highlights it.
function showLinkedOrder() {
  const card = /^#order-\d+$/.test(location.hash) ? document.getElementById(location.hash.slice(1)) : null;
  if (!card) return;
  card.classList.add("order-card-linked");
  card.scrollIntoView({ block: "center" });
}

// Saves a new status, then redraws the board with what the server has now.
async function changeStatus(id, newStatus) {
  if (newStatus === "cancelled" && !confirm("Otkazati porudžbinu? Proizvodi se vraćaju na stanje, mesta na radionici se oslobađaju, a plaćena porudžbina se vraća.")) return;

  showAdminMessage("Čuvanje…", "info");
  try {
    const result = await adminRequest(`/api/admin/orders/${id}/status`, "PUT", { status: newStatus });
    const emailNotes = {
      sent: " Kupcu je poslat e-mail.",
      mock: " E-mail kupcu nije poslat (probni režim, pogledajte stranicu E-mailovi porudžbina).",
      failed: " Pažnja: e-mail kupcu nije poslat.",
      none: " Kupac nije obavešten (vraćeno u poručene).",
    };
    showAdminMessage("Sačuvano." + (emailNotes[result.email] || ""), result.email === "failed" ? "warning" : "ok");
  } catch (error) {
    showAdminMessage(error.message, "error");
  }
  loadOrders().catch(() => {});   // always show what the server has now
}

searchFilter.addEventListener("input", renderOrders);
itemFilter.addEventListener("change", renderOrders);
paymentFilter.addEventListener("change", renderOrders);

// Removes one workshop place from an order (the person is e-mailed, the price of that place goes back to the card).
async function removeWorkshopPlace(orderId, workshopId, name) {
  if (!confirm(`Ukloniti mesto na radionici "${name}" iz ove porudžbine? Osoba dobija e-mail, a ako je plaćeno karticom, vraća se cena tog mesta. Ostale stavke porudžbine ostaju.`)) return;
  showAdminMessage("Čuvanje…", "info");
  try {
    const result = await adminRequest(`/api/admin/orders/${encodeURIComponent(orderId)}/workshops/${encodeURIComponent(workshopId)}`, "DELETE");
    showAdminMessage(`Mesto je uklonjeno i osobi je poslat e-mail.${result.refund > 0 ? ` Vraćeno na karticu: €${result.refund}.` : ""}${result.order_cancelled ? " Porudžbina je time otkazana." : ""}`, "ok");
  } catch (error) {
    showAdminMessage(error.message, "error");
  }
  loadOrders().catch(() => {});
}

// Buttons on the cards (one listener for the whole board; also the way to move cards on a touch screen).
board.addEventListener("click", (e) => {
  const removeButton = e.target.closest("button[data-remove-workshop]");
  if (removeButton) {
    removeWorkshopPlace(removeButton.dataset.order, removeButton.dataset.removeWorkshop, removeButton.dataset.name);
    return;
  }
  const button = e.target.closest("button[data-status]");
  if (button) changeStatus(button.dataset.id, button.dataset.status);
});

// Dragging a card to another lane.
board.addEventListener("dragstart", (e) => {
  const card = e.target.closest(".order-card");
  if (!card) return;
  dragged = orders.find((order) => order.id === Number(card.dataset.id));
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", card.dataset.id);   // Firefox needs some data to start a drag
});
board.addEventListener("dragover", (e) => {
  const lane = e.target.closest(".lane");
  if (!dragged || !lane || !canMove(dragged, lane.dataset.status)) return;
  e.preventDefault();   // tells the browser this lane accepts the card
  lane.classList.add("lane-drop");
});
board.addEventListener("dragleave", (e) => {
  const lane = e.target.closest(".lane");
  if (lane && !lane.contains(e.relatedTarget)) lane.classList.remove("lane-drop");
});
board.addEventListener("drop", (e) => {
  const lane = e.target.closest(".lane");
  if (!dragged || !lane || !canMove(dragged, lane.dataset.status)) return;
  e.preventDefault();
  const order = dragged;
  dragged = null;
  changeStatus(order.id, lane.dataset.status);
});
board.addEventListener("dragend", () => {
  dragged = null;
  board.querySelectorAll(".lane-drop").forEach((lane) => lane.classList.remove("lane-drop"));
});

loadOrders().catch(() => { showAdminMessage("Nije moguće učitati porudžbine.", "error"); });
