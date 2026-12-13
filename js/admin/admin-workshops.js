// Admin page "Radionice": a kanban board of the workshops.
// Aktivna: free places left. Popunjena: all places taken (the workshop moves here by itself).
// Završena: you marked it as finished (no more signups). Drag a card to Završena (or back to Aktivna, which
// starts again with 0 places taken), or use its button.
const LANE_LABELS = { active: "Aktivna", full: "Popunjena", finished: "Završena" };
const LANES = ["active", "full", "finished"];   // left to right

// Buttons per lane: [new status, button text]. Mirrors the status change rules in server/routes/admin.js.
const WORKSHOP_ACTIONS = {
  active: [["finished", "Označi kao završenu"]],
  full: [["finished", "Označi kao završenu"]],
  finished: [["active", "Vrati u aktivne"]],
};

const board = document.getElementById("board");

let workshops = [];
let dragged = null;   // the workshop being dragged right now
const openLists = new Set();   // ids of the workshops whose list of people is unfolded (kept when the board is redrawn)

// Can a card go from one lane to another? Popunjena is automatic, so nothing is dragged into it.
function canMove(from, to) {
  return (WORKSHOP_ACTIONS[from] || []).some(([status]) => status === to);
}

// The people who applied (bought a place) in the current round, with clickable e-mail and phone.
function signupsHtml(workshop) {
  if (!workshop.signups.length) return '<p class="muted">Još nema prijavljenih osoba.</p>';
  return `<ul class="signup-list">${workshop.signups.map((person) => `
    <li>
      <div class="signup-info">
      <strong>${escapeHtml(person.name)}</strong>${person.status === "reserved" ? ' <span class="order-status pay-unpaid">Čeka plaćanje</span>' : ""}<br>
      <a href="mailto:${escapeHtml(person.email)}">${escapeHtml(person.email)}</a><br>
      <a href="tel:${escapeHtml(person.phone)}">${escapeHtml(person.phone)}</a><br>
      <span class="muted">Porudžbina #${person.order_id}</span>
      </div>
      <button class="button signup-remove" type="button" data-remove-signup="${person.id}" data-name="${escapeHtml(person.name)}">Ukloni sa liste</button>
    </li>`).join("")}</ul>`;
}

// 2027-01-15 -> 15.01.2027.
function formatDate(isoDate) {
  return isoDate.split("-").reverse().join(".") + ".";
}

// A date field with its save button, for one round of a workshop (the current one or an earlier one).
function dateEditorHtml(workshopId, round, date) {
  return `<span data-date-box>
    <input type="date" data-date-input value="${escapeHtml(date || "")}" aria-label="Datum radionice">
    <button class="button" type="button" data-save-date data-id="${escapeHtml(workshopId)}" data-round="${round}">Sačuvaj datum</button>
  </span>`;
}

function workshopHtml(workshop) {
  const rows = [
    ["ID", escapeHtml(workshop.id)],
    ["Datum radionice", `${workshop.date ? formatDate(workshop.date) : '<span class="muted">nije postavljen</span>'}<br>${dateEditorHtml(workshop.id, workshop.round, workshop.date)}`],
    ["Popunjeno", `${workshop.taken}/${workshop.places}`],
    ["Pokušaji kad nije bilo mesta", String(workshop.full_tries)],
  ];
  const buttons = WORKSHOP_ACTIONS[workshop.status]
    .map(([newStatus, text]) =>
      `<button class="button" type="button" data-id="${escapeHtml(workshop.id)}" data-status="${newStatus}">${text}</button>`)
    .join("");

  const open = openLists.has(workshop.id);
  const toggle = `<button class="button" type="button" data-toggle="${escapeHtml(workshop.id)}" aria-expanded="${open}">${open ? "Sakrij prijavljene osobe" : "Pogledaj prijavljene osobe"} (${workshop.signups.length})</button>`;

  return `
    <article class="card order-card workshop-card workshop-card-${workshop.status}" data-id="${escapeHtml(workshop.id)}" draggable="true">
      <h4 class="card-title">${escapeHtml(workshop.title)}</h4>
      <dl class="order-info">
        ${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join("")}
      </dl>
      <div class="button-row">${toggle}${buttons}</div>
      ${open ? signupsHtml(workshop) : ""}
    </article>`;
}

function renderWorkshops() {
  board.innerHTML = LANES.map((status) => {
    const inLane = workshops.filter((workshop) => workshop.status === status);
    return `
      <section class="lane lane-${status}" data-status="${status}" aria-label="${LANE_LABELS[status]}">
        <h3 class="lane-title">${LANE_LABELS[status]} <span class="lane-count">${inLane.length}</span></h3>
        <div class="lane-cards">${inLane.map(workshopHtml).join("") || '<p class="muted">Nema radionica.</p>'}</div>
      </section>`;
  }).join("");
}

async function loadWorkshops() {
  workshops = await adminRequest("/api/admin/workshops");
  renderWorkshops();
}

// Saves the new status ("finished" or "active"), then redraws the board with what the server has now.
async function changeStatus(id, newStatus) {
  showAdminMessage("Čuvanje…", "info");
  try {
    await adminRequest(`/api/admin/workshops/${encodeURIComponent(id)}/status`, "PUT", { status: newStatus });
    showAdminMessage(
      newStatus === "active" ? "Sačuvano. Radionica je ponovo otvorena, mesta se broje ispočetka. Upišite datum novog termina." : "Sačuvano. Prijave za radionicu su zatvorene.",
      "ok");
  } catch (error) {
    showAdminMessage(error.message, "error");
  }
  loadWorkshops().catch(() => {});
}

// Removes one person who cancelled: her place is freed and she is e-mailed (server/routes/admin.js).
async function removeSignup(id, name) {
  if (!confirm(`Ukloniti osobu ${name} sa liste? Dobiće email da je prijava otkazana, a ako je porudžbina plaćena karticom, vraća se kotizacija za tu osobu.`)) return;
  showAdminMessage("Čuvanje…", "info");
  try {
    const result = await adminRequest(`/api/admin/workshops/signups/${encodeURIComponent(id)}`, "DELETE");
    showAdminMessage(`Osoba je uklonjena, mesto je slobodno i poslat joj je email.${result.refund > 0 ? ` Vraćeno na karticu: €${result.refund}.` : ""}${result.order_cancelled ? " Porudžbina je time otkazana." : ""}`, "ok");
  } catch (error) {
    showAdminMessage(error.message, "error");
  }
  loadWorkshops().catch(() => {});   // the places taken are counted again
}

// Saves the date of one round, then redraws the board.
async function saveDate(button) {
  const date = button.closest("[data-date-box]").querySelector("[data-date-input]").value;   // "" clears the date
  showAdminMessage("Čuvanje…", "info");
  try {
    await adminRequest(`/api/admin/workshops/${encodeURIComponent(button.dataset.id)}/rounds/${encodeURIComponent(button.dataset.round)}/date`, "PUT", { date });
    showAdminMessage(date ? "Datum je sačuvan." : "Datum je obrisan.", "ok");
  } catch (error) {
    showAdminMessage(error.message, "error");
  }
  loadWorkshops().catch(() => {});
}

board.addEventListener("click", (e) => {
  const saveButton = e.target.closest("button[data-save-date]");
  if (saveButton) {
    saveDate(saveButton);
    return;
  }
  const removeButton = e.target.closest("button[data-remove-signup]");
  if (removeButton) {
    removeSignup(removeButton.dataset.removeSignup, removeButton.dataset.name);
    return;
  }
  const toggle = e.target.closest("button[data-toggle]");
  if (toggle) {
    const id = toggle.dataset.toggle;
    if (!openLists.delete(id)) openLists.add(id);   // unfold / fold the list, no need to ask the server again
    renderWorkshops();
    return;
  }
  const button = e.target.closest("button[data-status]");
  if (button) changeStatus(button.dataset.id, button.dataset.status);
});

// Dragging a card to another lane.
board.addEventListener("dragstart", (e) => {
  const card = e.target.closest(".order-card");
  if (!card) return;
  dragged = workshops.find((workshop) => workshop.id === card.dataset.id);
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", card.dataset.id);   // Firefox needs some data to start a drag
});
board.addEventListener("dragover", (e) => {
  const lane = e.target.closest(".lane");
  if (!dragged || !lane || !canMove(dragged.status, lane.dataset.status)) return;
  e.preventDefault();   // tells the browser this lane accepts the card
  lane.classList.add("lane-drop");
});
board.addEventListener("dragleave", (e) => {
  const lane = e.target.closest(".lane");
  if (lane && !lane.contains(e.relatedTarget)) lane.classList.remove("lane-drop");
});
board.addEventListener("drop", (e) => {
  const lane = e.target.closest(".lane");
  if (!dragged || !lane || !canMove(dragged.status, lane.dataset.status)) return;
  e.preventDefault();
  const workshop = dragged;
  dragged = null;
  changeStatus(workshop.id, lane.dataset.status);
});
board.addEventListener("dragend", () => {
  dragged = null;
  board.querySelectorAll(".lane-drop").forEach((lane) => lane.classList.remove("lane-drop"));
});

loadWorkshops().catch(() => { showAdminMessage("Nije moguće učitati radionice.", "error"); });
