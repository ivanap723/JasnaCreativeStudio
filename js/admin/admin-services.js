// Admin page "Usluge": add, edit and delete services (the cards on the Usluge page and the page of each service) and manage their pictures.
// Text fields are saved with the row's "Sačuvaj" button; a picture is added or removed as soon as you choose it.
// Only the part that changed is redrawn (never the whole list), so unsaved typing in any row is kept.
const MAX_PHOTOS = 12;   // same as SERVICE_MAX_PHOTOS in server/lib/config.js

// The pictures of a service and the field to add more. Only this part is redrawn when a picture changes.
function photosHtml(photos) {
  return `
    ${photos.length < MAX_PHOTOS
      ? `<label class="button">Dodaj slike <input type="file" accept="image/*" multiple hidden data-add-service-photos></label>`
      : `<p class="muted">Najviše ${MAX_PHOTOS} slika.</p>`}
    ${photos.length === 0 ? '<p class="muted">Nema slika. Usluga se ne prikazuje na sajtu bez slike.</p>' : ""}
    <ul class="workshop-photo-list">${photos.map((photo, i) => `
      <li><img src="${escapeHtml(photo.url)}" alt="Slika ${i + 1}">
        <button class="button" type="button" data-remove-service-photo="${photo.id}">Ukloni</button></li>`).join("")}
    </ul>`;
}

// The always visible line of a service: small picture, title, "Sakrivena".
function summaryHtml(service, photos) {
  return `
    ${photos[0] ? `<img class="product-thumb" src="${escapeHtml(photos[0].url)}" alt="">` : '<span class="product-thumb-empty"></span>'}
    <span class="product-summary-name">${escapeHtml(service.title)}</span>
    ${service.visible ? '<span class="product-tag product-tag-visible">Vidljiva</span>' : '<span class="product-tag product-tag-hidden">Sakrivena</span>'}`;
}

function serviceHtml(s, open = false) {
  return `
    <details class="product-item" data-id="${s.id}"${open ? " open" : ""}>
      <summary>${summaryHtml(s, s.photos)}</summary>
      <div class="product-body admin-form"><div class="admin-form-grid">
        <div class="product-fields admin-form-text">
          <label>Naziv <input type="text" data-field="title" maxlength="100" value="${escapeHtml(s.title)}"></label>
          <label>Kratak opis (na kartici) <textarea data-field="summary" maxlength="200" rows="2">${escapeHtml(s.summary)}</textarea></label>
          <label>Detaljan opis (na stranici usluge) <textarea data-field="details" maxlength="3000" rows="8">${escapeHtml(s.details)}</textarea></label>
          <label class="product-visible"><input type="checkbox" data-field="visible"${s.visible ? " checked" : ""}> Prikazana na sajtu</label>
        </div>
        <section class="admin-form-photos"><h4 class="photos-title">Slike</h4><div class="admin-form-photos-box"><div class="workshop-photos service-photos">${photosHtml(s.photos)}</div></div></section>
        <div class="button-row admin-form-buttons">
          <button class="button" type="button" data-action="save-service">Sačuvaj</button>
          <button class="button" type="button" data-action="delete-service">Obriši</button>
        </div>
      </div></div>
    </details>`;
}

// A row remembers what is saved on the server (for its summary line) and its pictures, apart from what is typed in its fields.
function remember(row, service) {
  row.saved = { title: service.title, visible: service.visible };
  row.photos = service.photos;
}

function drawSummary(row) {
  row.querySelector("summary").innerHTML = summaryHtml(row.saved, row.photos);
}

function drawPhotos(row) {
  row.querySelector(".service-photos").innerHTML = photosHtml(row.photos);
  drawSummary(row);
}

async function loadServices() {
  const services = await adminRequest("/api/admin/services");
  const list = document.getElementById("service-list");
  list.innerHTML = services.map((s) => `<li>${serviceHtml(s)}</li>`).join("");
  list.querySelectorAll(".product-item").forEach((row, i) => remember(row, services[i]));
}

function readRow(row) {
  const field = (name) => row.querySelector(`[data-field="${name}"]`);
  return { title: field("title").value, summary: field("summary").value, details: field("details").value, visible: field("visible").checked };
}

// Runs a server action with the "Čuvanje…" / result messages and returns what it returned (undefined if it failed).
async function run(doneText, action) {
  showAdminMessage("Čuvanje…", "info");
  try {
    const result = await action();
    showAdminMessage(doneText, "ok");
    return result;
  } catch (error) {
    showAdminMessage(error.message, "error");
  }
}

document.getElementById("add-service").addEventListener("click", async () => {
  const service = { title: "Nova usluga", summary: "", details: "", visible: false };
  const created = await run("Usluga je dodata. Popunite podatke, dodajte sliku i sačuvajte.", () => adminRequest("/api/admin/services", "POST", service));
  if (!created) return;
  const item = document.createElement("li");
  item.innerHTML = serviceHtml({ ...service, id: created.id, photos: [] }, true);   // opened, ready to fill in
  document.getElementById("service-list").appendChild(item);
  remember(item.querySelector(".product-item"), { ...service, photos: [] });
  item.querySelector('[data-field="title"]').select();
});

document.addEventListener("click", async (e) => {
  const button = e.target.closest("button");
  const row = e.target.closest(".product-item");
  if (!button || !row) return;
  const id = row.dataset.id;

  if (button.dataset.action === "save-service") {
    const data = readRow(row);
    if (await run("Sačuvano.", () => adminRequest(`/api/admin/services/${id}`, "PUT", data))) {
      row.saved = { title: data.title.trim(), visible: data.visible };
      drawSummary(row);
    }
  } else if (button.dataset.action === "delete-service") {
    const title = row.querySelector('[data-field="title"]').value;
    if (confirm(`Obrisati uslugu „${title}“? Ovo se ne može poništiti.`)) {
      if (await run("Usluga je obrisana.", () => adminRequest(`/api/admin/services/${id}`, "DELETE"))) row.parentElement.remove();
    }
  } else if (button.dataset.removeServicePhoto !== undefined) {
    const photoId = Number(button.dataset.removeServicePhoto);
    if (await run("Slika je uklonjena.", () => adminRequest(`/api/admin/services/${id}/photos/${photoId}`, "DELETE"))) {
      row.photos = row.photos.filter((photo) => photo.id !== photoId);
      drawPhotos(row);
    }
  }
});

// Chosen pictures are shrunk to JPEG (photoToJpeg, admin-common.js) and uploaded one by one.
document.addEventListener("change", async (e) => {
  if (e.target.dataset.addServicePhotos === undefined || !e.target.files.length) return;
  const row = e.target.closest(".product-item");
  const files = [...e.target.files];
  showAdminMessage("Čuvanje…", "info");
  try {
    for (const file of files) {
      if (row.photos.length >= MAX_PHOTOS) throw new Error(`Usluga može imati najviše ${MAX_PHOTOS} slika.`);
      let jpeg;
      try {
        jpeg = await photoToJpeg(file);
      } catch {
        throw new Error("Ova slika se ne može otvoriti. Koristite JPG ili PNG.");
      }
      const response = await fetch(`/api/admin/services/${row.dataset.id}/photos`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: jpeg });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Greška (${response.status})`);
      row.photos.push(data.photo);
      drawPhotos(row);
    }
    showAdminMessage(files.length > 1 ? "Slike su sačuvane." : "Slika je sačuvana.", "ok");
  } catch (error) {
    showAdminMessage(error.message, "error");
    drawPhotos(row);
  }
});

loadServices().catch(() => { showAdminMessage("Nije moguće učitati usluge.", "error"); });
