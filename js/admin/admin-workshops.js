// Admin page "Radionice": a kanban board of the workshops.
// Aktivna: free places left. Popunjena: all places taken (the workshop moves here by itself).
// Završena: you marked it as finished (no more signups). Drag a card to Završena (or back to Aktivna, which
// starts again with 0 places taken), or use its button.
const LANE_LABELS = { active: "Aktivna", full: "Popunjena", finished: "Završena" };
const LANES = ["active", "full", "finished"];   // left to right

// Buttons per lane: [new status, button text]. Mirrors the status change rules in server/routes/admin/workshops.js.
const WORKSHOP_ACTIONS = {
  active: [["finished", "Označi kao završenu"]],
  full: [["finished", "Označi kao završenu"]],
  finished: [["active", "Vrati u aktivne"]],
};

const board = document.getElementById("board");

let workshops = [];
let dragged = null;   // the workshop being dragged right now
const MIN_PHOTOS = 4;   // same as WORKSHOP_MIN_PHOTOS in server/lib/config.js
const MAX_PHOTOS = 12;  // same as WORKSHOP_MAX_PHOTOS
const openEdits = new Set();   // ids of the workshops whose "Izmeni" form is open
const openLists = new Set();   // ids of the workshops whose list of people is unfolded (kept when the board is redrawn)

// Can a card go from one lane to another? Popunjena is automatic, so nothing is dragged into it.
function canMove(from, to) {
  return (WORKSHOP_ACTIONS[from] || []).some(([status]) => status === to);
}

// The people who applied (bought a place) in the current round, with clickable e-mail and phone.
// A finished workshop keeps its list as it was: no "Ukloni sa liste".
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
      ${workshop.status === "finished" ? "" : `<button class="button signup-remove" type="button" data-remove-signup="${person.id}" data-name="${escapeHtml(person.name)}">Ukloni sa liste</button>`}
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

// "Izmeni": the text, price, places and pictures of a workshop. The workshop stays in its column. Pictures are added and removed at once
// (not with "Sačuvaj izmene"); what was typed in the fields is kept when the pictures change.
function editFormHtml(workshop) {
  return `<form class="new-workshop-form admin-form" data-edit-form="${escapeHtml(workshop.id)}"><div class="admin-form-grid">
    <div class="admin-form-text">
      <label>Naziv radionice <input type="text" name="title" maxlength="100" required value="${escapeHtml(workshop.title)}"></label>
      <label>Broj mesta <input type="number" name="places" min="${Math.max(workshop.taken, 1)}" max="100" step="1" inputmode="numeric" required value="${workshop.places}"></label>
      <label>Cena po osobi (€) <input type="number" name="price" min="0.01" step="0.01" inputmode="decimal" required value="${workshop.price}"></label>
      <label>Lokacija <input type="text" name="location" maxlength="100" required value="${escapeHtml(workshop.location || "")}"></label>
      <label>Opis <textarea name="description" rows="8" maxlength="2000" required>${escapeHtml(workshop.description || "")}</textarea></label>
    </div>
    <section class="admin-form-photos"><h4 class="photos-title">Slike (${workshop.photos.length})</h4><p class="muted photos-note">Ove slike se prikazuju u karuselu na kartici radionice i na stranici radionice.</p><div class="admin-form-photos-box">${photosHtml(workshop)}</div></section>
    <div class="button-row admin-form-buttons">
      <button class="button" type="submit">Sačuvaj izmene</button>
      <button class="button" type="button" data-cancel-edit="${escapeHtml(workshop.id)}">Odustani</button>
    </div>
  </div></form>`;
}

// The pictures of a workshop: each with "Ukloni" (not below the minimum) and a field to add more.
function photosHtml(workshop) {
  const canRemove = workshop.photos.length > MIN_PHOTOS;
  const canAdd = workshop.photos.length < MAX_PHOTOS;
  return `<div class="workshop-photos">
    ${canAdd ? `<label class="button">Dodaj slike <input type="file" accept="image/*" multiple hidden data-add-photos="${escapeHtml(workshop.id)}"></label>` : `<p class="muted">Najviše ${MAX_PHOTOS} slika.</p>`}
    <ul class="workshop-photo-list">${workshop.photos.map((photo, i) => `
      <li><img src="${escapeHtml(photo.url)}" alt="Slika ${i + 1}">
        <button class="button" type="button" data-remove-workshop-photo="${photo.id}" data-id="${escapeHtml(workshop.id)}"${canRemove ? "" : " disabled"}>Ukloni</button></li>`).join("")}
    </ul>
    ${canRemove ? "" : `<p class="muted">Radionica mora imati najmanje ${MIN_PHOTOS} slike.</p>`}
  </div>`;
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

  const editOpen = openEdits.has(workshop.id);
  const editButton = `<button class="button" type="button" data-edit-workshop="${escapeHtml(workshop.id)}" aria-expanded="${editOpen}">${editOpen ? "Zatvori izmenu" : "Izmeni"}</button>`;
  const open = openLists.has(workshop.id);
  const toggle = `<button class="button" type="button" data-toggle="${escapeHtml(workshop.id)}" aria-expanded="${open}">${open ? "Sakrij prijavljene osobe" : "Prijavljene osobe"} (${workshop.signups.length})</button>`;

  return `
    <article class="card order-card workshop-card workshop-card-${workshop.status}" data-id="${escapeHtml(workshop.id)}" draggable="true">
      <h4 class="card-title">${escapeHtml(workshop.title)}</h4>
      <dl class="order-info">
        ${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join("")}
      </dl>
      <div class="button-row">${toggle}${editButton}${buttons}</div>
      ${editOpen ? editFormHtml(workshop) : ""}
      ${open ? signupsHtml(workshop) : ""}
    </article>`;
}

// Filter by the date of the workshop (current round). With a date set, workshops without a date are hidden.
const dateFrom = document.getElementById("date-from-filter");
const dateTo = document.getElementById("date-to-filter");
function matchesDates(workshop) {
  if (!dateFrom.value && !dateTo.value) return true;
  if (!workshop.date) return false;
  return (!dateFrom.value || workshop.date >= dateFrom.value) && (!dateTo.value || workshop.date <= dateTo.value);
}
dateFrom.addEventListener("change", () => renderWorkshops());
dateTo.addEventListener("change", () => renderWorkshops());

// Redrawing the board (e.g. after a picture is added) must not wipe what is typed in an open "Izmeni" form.
function renderWorkshops() {
  const drafts = new Map([...board.querySelectorAll("form[data-edit-form]")].map((form) =>
    [form.dataset.editForm, Object.fromEntries([...form.elements].filter((el) => el.name && el.type !== "file").map((el) => [el.name, el.value]))]));
  const shown = workshops.filter(matchesDates);
  document.getElementById("filter-info").textContent = shown.length < workshops.length ? `Prikazano ${shown.length} od ${workshops.length} radionica.` : "";
  board.innerHTML = LANES.map((status) => {
    const inLane = shown.filter((workshop) => workshop.status === status);
    return `
      <section class="lane lane-${status}" data-status="${status}" aria-label="${LANE_LABELS[status]}">
        <h3 class="lane-title">${LANE_LABELS[status]} <span class="lane-count">${inLane.length}</span></h3>
        <div class="lane-cards">${inLane.map(workshopHtml).join("") || '<p class="muted">Nema radionica.</p>'}</div>
      </section>`;
  }).join("");
  drafts.forEach((values, id) => {
    const form = board.querySelector(`form[data-edit-form="${CSS.escape(id)}"]`);
    if (form) Object.entries(values).forEach(([name, value]) => { form.elements[name].value = value; });
  });
}

async function loadWorkshops() {
  workshops = await adminRequest("/api/admin/workshops");
  renderWorkshops();
}

// Saves the new status ("finished" or "active"), then redraws the board with what the server has now.
async function changeStatus(id, newStatus) {
  // Reopening needs the date of the new round: it is the "Datum radionice" field of the finished card.
  let date;
  if (newStatus === "active") {
    date = board.querySelector(`.workshop-card[data-id="${CSS.escape(id)}"] [data-date-input]`)?.value;
    if (!date) {
      showAdminMessage("Upišite datum u polje Datum radionice pre nego što je vratite u aktivne.", "error");
      return;
    }
  }
  showAdminMessage("Čuvanje…", "info");
  try {
    await adminRequest(`/api/admin/workshops/${encodeURIComponent(id)}/status`, "PUT", { status: newStatus, date });
    showAdminMessage(
      newStatus === "active" ? "Sačuvano. Radionica je ponovo otvorena, mesta se broje ispočetka." : "Sačuvano. Prijave za radionicu su zatvorene.",
      "ok");
  } catch (error) {
    showAdminMessage(error.message, "error");
  }
  loadWorkshops().catch(() => {});
}

// Removes one person who cancelled: her place is freed and she is e-mailed (server/lib/order-actions.js).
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

// "Dodaj radionicu": the form opens under the button. The picture is shrunk to a JPEG and uploaded first, then the workshop is saved with its name.
const newForm = document.getElementById("new-workshop-form");

// The pictures chosen for the new workshop (kept here until "Sačuvaj radionicu"), shown like the pictures of an existing workshop.
let newFiles = [];
const newPhotosBox = document.getElementById("new-photos-box");
function drawNewPhotos() {
  newPhotosBox.querySelectorAll("img").forEach((img) => URL.revokeObjectURL(img.src));
  newPhotosBox.innerHTML = `<div class="workshop-photos">
    ${newFiles.length < MAX_PHOTOS ? '<label class="button">Dodaj slike <input type="file" accept="image/*" multiple hidden data-new-photos></label>' : `<p class="muted">Najviše ${MAX_PHOTOS} slika.</p>`}
    <ul class="workshop-photo-list">${newFiles.map((file, i) => `
      <li><img src="${URL.createObjectURL(file)}" alt="Slika ${i + 1}"><button class="button" type="button" data-remove-new-photo="${i}">Ukloni</button></li>`).join("")}
    </ul>
    ${newFiles.length < MIN_PHOTOS ? `<p class="muted">Radionica mora imati najmanje ${MIN_PHOTOS} slike.</p>` : ""}
  </div>`;
}
newPhotosBox.addEventListener("change", (e) => {
  if (e.target.dataset.newPhotos === undefined) return;
  newFiles = [...newFiles, ...e.target.files].slice(0, MAX_PHOTOS);
  drawNewPhotos();
});
newPhotosBox.addEventListener("click", (e) => {
  const button = e.target.closest("button[data-remove-new-photo]");
  if (!button) return;
  newFiles.splice(Number(button.dataset.removeNewPhoto), 1);
  drawNewPhotos();
});
newForm.addEventListener("reset", () => { newFiles = []; drawNewPhotos(); });
drawNewPhotos();
document.getElementById("add-workshop").addEventListener("click", () => {
  newForm.hidden = !newForm.hidden;
  if (!newForm.hidden) newForm.elements.title.focus();
});
document.getElementById("cancel-new-workshop").addEventListener("click", () => {
  newForm.reset();
  newForm.hidden = true;
});
// Shrinks a picture to a JPEG and uploads it; returns the name the server gave it.
async function uploadPhoto(file) {
  let jpeg;
  try {
    jpeg = await photoToJpeg(file);
  } catch {
    throw new Error("Ova slika se ne može otvoriti. Koristite JPG ili PNG.");
  }
  const upload = await fetch("/api/admin/workshops/image", { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: jpeg });
  const uploaded = await upload.json().catch(() => ({}));
  if (!upload.ok) throw new Error(uploaded.error || `Greška (${upload.status})`);
  return uploaded.image;
}

newForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const field = (name) => newForm.elements[name].value.trim();
  const files = newFiles;
  if (files.length < MIN_PHOTOS || files.length > MAX_PHOTOS) {
    showAdminMessage(`Izaberite od ${MIN_PHOTOS} do ${MAX_PHOTOS} slika.`, "error");
    return;
  }
  showAdminMessage("Čuvanje…", "info");
  try {
    const images = [];
    for (const file of files) images.push(await uploadPhoto(file));
    await adminRequest("/api/admin/workshops", "POST", {
      title: field("title"), places: Number(field("places")), price: Number(field("price")),
      location: field("location"), description: field("description"), images,
    });
    newForm.reset();
    newForm.hidden = true;
    showAdminMessage("Radionica je dodata u kolonu Završena. Upišite datum i vratite je u aktivne da bi primala prijave.", "ok");
    await loadWorkshops();
  } catch (error) {
    showAdminMessage(error.message, "error");
  }
});

// Adds more pictures to a workshop that exists.
async function addPhotos(id, files) {
  if (!files.length) return;
  showAdminMessage("Čuvanje…", "info");
  try {
    for (const file of files) {
      const image = await uploadPhoto(file);
      await adminRequest(`/api/admin/workshops/${encodeURIComponent(id)}/photos`, "POST", { image });
    }
    showAdminMessage("Slike su dodate.", "ok");
  } catch (error) {
    showAdminMessage(error.message, "error");
  }
  loadWorkshops().catch(() => {});
}

async function removePhoto(id, photoId) {
  if (!confirm("Ukloniti ovu sliku radionice?")) return;
  showAdminMessage("Čuvanje…", "info");
  try {
    await adminRequest(`/api/admin/workshops/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}`, "DELETE");
    showAdminMessage("Slika je uklonjena.", "ok");
  } catch (error) {
    showAdminMessage(error.message, "error");
  }
  loadWorkshops().catch(() => {});
}

board.addEventListener("change", (e) => {
  const input = e.target.closest("input[data-add-photos]");
  if (input) addPhotos(input.dataset.addPhotos, [...input.files]);
});

// Saves the edited workshop; it stays in the column it was in.
board.addEventListener("submit", async (e) => {
  const form = e.target.closest("form[data-edit-form]");
  if (!form) return;
  e.preventDefault();
  const id = form.dataset.editForm;
  showAdminMessage("Čuvanje…", "info");
  try {
    await adminRequest(`/api/admin/workshops/${encodeURIComponent(id)}`, "PUT", {
      title: form.elements.title.value, places: Number(form.elements.places.value), price: Number(form.elements.price.value),
      location: form.elements.location.value, description: form.elements.description.value,
    });
    openEdits.delete(id);
    showAdminMessage("Izmene su sačuvane.", "ok");
    await loadWorkshops();
  } catch (error) {
    showAdminMessage(error.message, "error");
  }
});

board.addEventListener("click", (e) => {
  const editToggle = e.target.closest("button[data-edit-workshop], button[data-cancel-edit]");
  if (editToggle) {
    const id = editToggle.dataset.editWorkshop || editToggle.dataset.cancelEdit;
    if (!openEdits.delete(id)) openEdits.add(id);
    renderWorkshops();
    return;
  }
  const removePhotoButton = e.target.closest("button[data-remove-workshop-photo]");
  if (removePhotoButton) {
    removePhoto(removePhotoButton.dataset.id, removePhotoButton.dataset.removeWorkshopPhoto);
    return;
  }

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
