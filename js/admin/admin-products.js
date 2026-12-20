// Admin page "Proizvodi": add, edit and delete products, set their stock, show/hide them and upload photos.
// Text fields and newly picked photos are saved with the row's "Sačuvaj" button (picked photos wait in `row.pending` until then); removing a saved photo happens at once.
// Only the part that changed is redrawn (never the whole list), so unsaved typing in any row is kept.


const MAX_PHOTOS = 8;   // same as PRODUCT_MAX_PHOTOS in server/lib/config.js

// The photos and the field to add more. Only this part is redrawn when a photo changes, so what you typed in the other fields stays.
function photoBoxHtml(photos, pending = []) {
  const total = photos.length + pending.length;
  return `
    ${total < MAX_PHOTOS
      ? '<label class="button">Dodaj slike <input type="file" accept="image/*" multiple hidden data-action="photo"></label>'
      : `<p class="muted">Najviše ${MAX_PHOTOS} slika.</p>`}
    ${total === 0 ? '<p class="muted">Nema slika.</p>' : ""}
    <ul class="workshop-photo-list">${photos.map((photo, i) => `
      <li><img src="${escapeHtml(photo.url)}" alt="Slika ${i + 1}">
        <button class="button" type="button" data-remove-product-photo="${photo.id}">Ukloni</button></li>`).join("")}
      ${pending.map((p, i) => `
      <li><img src="${p.url}" alt="Nova slika ${i + 1}"> <span class="muted">Nije sačuvano</span>
        <button class="button" type="button" data-remove-pending-photo="${i}">Ukloni</button></li>`).join("")}
    </ul>`;
}

// The always visible line of a product (what is saved on the server): small photo, name, price, pieces, "Sakriven".
function summaryHtml(p) {
  return `
    ${p.photos[0] ? `<img class="product-thumb" src="${escapeHtml(p.photos[0].url)}" alt="">` : '<span class="product-thumb-empty"></span>'}
    <span class="product-summary-name">${escapeHtml(p.name)}</span>
    <span>€${p.price}</span>
    <span>Količina: ${p.quantity}</span>
    ${p.quantity >= 1 ? "" : '<span class="product-tag product-tag-sold-out">Rasprodato</span>'}
    ${p.visible ? '<span class="product-tag product-tag-visible">Vidljiv</span>' : '<span class="product-tag product-tag-hidden">Sakriven</span>'}`;
}

function productHtml(p, open = false) {
  return `
    <details class="product-item${p.quantity >= 1 ? "" : " product-sold-out"}" data-id="${p.id}"${open ? " open" : ""}>
      <summary>${summaryHtml(p)}</summary>
      <div class="product-body admin-form"><div class="admin-form-grid">
        <div class="product-fields admin-form-text">
          <label>Naziv <input type="text" data-field="name" maxlength="100" value="${escapeHtml(p.name)}"></label>
          <label>Dimenzije <textarea data-field="dimensions" maxlength="500">${escapeHtml(p.dimensions)}</textarea></label>
          <label>Opis <textarea data-field="description" maxlength="1000">${escapeHtml(p.description)}</textarea></label>
          <div class="product-numbers">
            <label>Cena (€) <input type="number" data-field="price" min="0" step="0.01" inputmode="decimal" value="${p.price}"></label>
            <label>Količina <input type="number" data-field="quantity" min="0" step="1" inputmode="numeric" value="${p.quantity}"></label>
          </div>
          <label class="product-visible"><input type="checkbox" data-field="visible"${p.visible ? " checked" : ""}> Prikazan na sajtu</label>
        </div>
        <section class="admin-form-photos"><h4 class="photos-title">Slike</h4><div class="admin-form-photos-box"><div class="workshop-photos product-photo-box">${photoBoxHtml(p.photos)}</div></div></section>
        <div class="button-row admin-form-buttons">
          <button class="button" type="button" data-action="save">Sačuvaj</button>
          <button class="button" type="button" data-action="delete">Obriši</button>
        </div>
      </div></div>
    </details>`;
}

// A row remembers what is saved on the server (for its summary line), apart from what is typed in its fields.
function rememberSaved(row, saved) {
  row.savedData = saved;
  row.photos = saved.photos;
  row.pending = [];   // picked photos not saved yet: { jpeg, url }
}

async function loadProducts() {
  const products = await adminRequest("/api/admin/products");
  const list = document.getElementById("product-list");
  list.innerHTML = products.map((p) => `<li>${productHtml(p)}</li>`).join("");
  list.querySelectorAll(".product-item").forEach((row, i) => rememberSaved(row, products[i]));
}

// Reads the text fields of one row in the shape the server expects.
function readRow(row) {
  const field = (name) => row.querySelector(`[data-field="${name}"]`);
  return {
    name: field("name").value,
    dimensions: field("dimensions").value,
    description: field("description").value,
    price: Number(field("price").value),
    quantity: Number(field("quantity").value),
    visible: field("visible").checked,
  };
}

// Runs a server action with the "Čuvanje…" / result messages and returns what the action returned
// (undefined if it failed). The list is never reloaded, so nothing you typed is lost.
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

// Redraws the pictures of one row (and its small photo in the top line), without touching its text fields.
function showPhotos(row) {
  row.querySelector(".product-photo-box").innerHTML = photoBoxHtml(row.photos, row.pending);
  updateSummary(row);
}

// Redraws the always visible line of a row from what is saved: the photos come from the row, the rest from `saved`.
function updateSummary(row, saved) {
  if (saved) row.savedData = { ...saved, photos: row.photos };
  const product = { ...row.savedData, photos: row.photos };
  row.querySelector("summary").innerHTML = summaryHtml(product);
  row.classList.toggle("product-sold-out", product.quantity < 1);
}

document.getElementById("add-product").addEventListener("click", async () => {
  const product = { name: "Novi proizvod", price: 0, dimensions: "", description: "", quantity: 0, visible: false };
  const created = await run("Proizvod je dodat. Popunite podatke i sačuvajte.", () => adminRequest("/api/admin/products", "POST", product));
  if (created) {
    const item = document.createElement("li");
    item.innerHTML = productHtml({ ...product, id: created.id, photos: [] }, true);   // opened, ready to fill in
    document.getElementById("product-list").appendChild(item);
    rememberSaved(item.querySelector(".product-item"), { ...product, photos: [] });
    item.querySelector(".product-item").dataset.isNew = "1";   // a new product cannot be saved without a photo
    item.querySelector('[data-field="name"]').select();
  }
});

document.addEventListener("click", async (e) => {
  const button = e.target.closest("button");
  const row = e.target.closest(".product-item");
  if (!button || !row) return;
  const id = row.dataset.id;

  if (button.dataset.action === "save") {
    if (row.dataset.isNew && row.photos.length + row.pending.length === 0) {
      showAdminMessage("Dodajte sliku proizvoda pre čuvanja.", "error");
      return;
    }
    const data = readRow(row);
    if (await run("Sačuvano.", () => adminRequest(`/api/admin/products/${id}`, "PUT", data))) {
      delete row.dataset.isNew;
      updateSummary(row, data);
      await uploadPending(row);
    }
  } else if (button.dataset.action === "delete") {
    const name = row.querySelector('[data-field="name"]').value;
    if (confirm(`Obrisati proizvod „${name}“? Ovo se ne može poništiti.`)) {
      if (await run("Proizvod je obrisan.", () => adminRequest(`/api/admin/products/${id}`, "DELETE"))) row.parentElement.remove();
    }
  } else if (button.dataset.removePendingPhoto !== undefined) {
    const [removed] = row.pending.splice(Number(button.dataset.removePendingPhoto), 1);
    URL.revokeObjectURL(removed.url);
    showPhotos(row);
  } else if (button.dataset.removeProductPhoto !== undefined) {
    const photoId = Number(button.dataset.removeProductPhoto);
    if (await run("Slika je uklonjena.", () => adminRequest(`/api/admin/products/${id}/photos/${photoId}`, "DELETE"))) {
      row.photos = row.photos.filter((photo) => photo.id !== photoId);
      showPhotos(row);
    }
  }
});

// Uploads the picked photos of a row (after its text was saved) one by one.
async function uploadPending(row) {
  while (row.pending.length) {
    const next = row.pending[0];
    const saved = await run("Slika je sačuvana.", async () => {
      const response = await fetch(`/api/admin/products/${row.dataset.id}/photos`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: next.jpeg });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Greška (${response.status})`);
      return data.photo;
    });
    if (!saved) break;
    row.pending.shift();
    URL.revokeObjectURL(next.url);
    row.photos.push(saved);
    showPhotos(row);
  }
}

// Chosen pictures are shrunk to JPEG (photoToJpeg, admin-common.js) and only shown; they are uploaded by "Sačuvaj".
document.addEventListener("change", async (e) => {
  if (e.target.dataset.action !== "photo" || !e.target.files.length) return;
  const row = e.target.closest(".product-item");
  const files = [...e.target.files];
  try {
    for (const file of files) {
      if (row.photos.length + row.pending.length >= MAX_PHOTOS) throw new Error(`Proizvod može imati najviše ${MAX_PHOTOS} slika.`);
      let jpeg;
      try {
        jpeg = await photoToJpeg(file);
      } catch {
        throw new Error("Ova slika se ne može otvoriti. Koristite JPG ili PNG.");
      }
      row.pending.push({ jpeg, url: URL.createObjectURL(jpeg) });
      showPhotos(row);
    }
  } catch (error) {
    showAdminMessage(error.message, "error");
    showPhotos(row);
  }
});

loadProducts().catch(() => { showAdminMessage("Nije moguće učitati proizvode.", "error"); });
