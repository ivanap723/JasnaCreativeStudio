// Admin page "Proizvodi": add, edit and delete products, set their stock, show/hide them and upload photos.
// Text fields are saved with the row's "Sačuvaj" button; a photo is saved as soon as you pick it.
// Only the part that changed is redrawn (never the whole list), so unsaved typing in any row is kept.

const MAX_PHOTO_SIZE = 1200;   // longest side in pixels; bigger photos are shrunk before they are uploaded

// The photo and its buttons. Only this part is redrawn when a photo changes, so what you typed in the other fields stays.
function photoBoxHtml(image, name) {
  return `
    ${image ? `<img src="/images/products/${escapeHtml(image)}" alt="${escapeHtml(name)}">` : '<div class="product-photo-empty muted">Nema slike</div>'}
    <label class="button">${image ? "Promeni sliku" : "Dodaj sliku"}
      <input type="file" accept="image/*" data-action="photo" hidden>
    </label>
    ${image ? '<button class="button" type="button" data-action="remove-photo">Ukloni sliku</button>' : ""}`;
}

// The always visible line of a product (what is saved on the server): small photo, name, price, pieces, "Sakriven".
function summaryHtml(p) {
  return `
    ${p.image ? `<img class="product-thumb" src="/images/products/${escapeHtml(p.image)}" alt="">` : '<span class="product-thumb-empty"></span>'}
    <span class="product-summary-name">${escapeHtml(p.name)}</span>
    <span>€${p.price}</span>
    <span>Količina: ${p.quantity}</span>
    ${p.quantity >= 1 ? "" : '<span class="product-tag product-tag-sold-out">Rasprodato</span>'}
    ${p.visible ? "" : '<span class="product-tag">Sakriven</span>'}`;
}

function productHtml(p, open = false) {
  return `
    <details class="product-item${p.quantity >= 1 ? "" : " product-sold-out"}" data-id="${p.id}"${open ? " open" : ""}>
      <summary>${summaryHtml(p)}</summary>
      <div class="product-body">
      <div class="product-photo-box">${photoBoxHtml(p.image, p.name)}</div>
      <div class="product-fields">
        <label>Naziv <input type="text" data-field="name" maxlength="100" value="${escapeHtml(p.name)}"></label>
        <label>Opis <textarea data-field="description" maxlength="500">${escapeHtml(p.description)}</textarea></label>
        <div class="product-numbers">
          <label>Cena (€) <input type="number" data-field="price" min="0" step="0.01" inputmode="decimal" value="${p.price}"></label>
          <label>Količina <input type="number" data-field="quantity" min="0" step="1" inputmode="numeric" value="${p.quantity}"></label>
        </div>
        <label class="product-visible"><input type="checkbox" data-field="visible"${p.visible ? " checked" : ""}> Prikazan na sajtu</label>
        <div class="button-row">
          <button class="button" type="button" data-action="save">Sačuvaj</button>
          <button class="button" type="button" data-action="delete">Obriši</button>
        </div>
      </div>
      </div>
    </details>`;
}

// A row remembers what is saved on the server (for its summary line), apart from what is typed in its fields.
function rememberSaved(row, saved) {
  row.savedData = saved;
  row.dataset.image = saved.image || "";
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
    description: field("description").value,
    price: Number(field("price").value),
    quantity: Number(field("quantity").value),
    visible: field("visible").checked,
  };
}

// Shrinks a photo to a JPEG (the phone's original can be several MB) and returns it as a Blob.
async function photoToJpeg(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_PHOTO_SIZE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error())), "image/jpeg", 0.85));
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

// Shows a new photo (or none) in one row, without touching its text fields.
function showPhoto(row, image) {
  const name = row.querySelector('[data-field="name"]').value;
  row.querySelector(".product-photo-box").innerHTML = photoBoxHtml(image, name);
  row.dataset.image = image || "";
  updateSummary(row);
}

// Redraws the always visible line of a row from what is saved: the photo comes from the row, the rest from `saved`.
function updateSummary(row, saved) {
  if (saved) row.savedData = saved;
  const product = { ...row.savedData, image: row.dataset.image || null };
  row.querySelector("summary").innerHTML = summaryHtml(product);
  row.classList.toggle("product-sold-out", product.quantity < 1);
}

document.getElementById("add-product").addEventListener("click", async () => {
  const product = { name: "Novi proizvod", price: 0, description: "", quantity: 0, visible: false };
  const created = await run("Proizvod je dodat. Popunite podatke i sačuvajte.", () => adminRequest("/api/admin/products", "POST", product));
  if (created) {
    const item = document.createElement("li");
    item.innerHTML = productHtml({ ...product, id: created.id, image: null }, true);   // opened, ready to fill in
    document.getElementById("product-list").appendChild(item);
    rememberSaved(item.querySelector(".product-item"), { ...product, image: null });
    item.querySelector('[data-field="name"]').select();
  }
});

document.addEventListener("click", async (e) => {
  const button = e.target.closest("button[data-action]");
  const row = e.target.closest(".product-item");
  if (!button || !row) return;
  const id = row.dataset.id;

  if (button.dataset.action === "save") {
    const data = readRow(row);
    if (await run("Sačuvano.", () => adminRequest(`/api/admin/products/${id}`, "PUT", data))) updateSummary(row, data);
  } else if (button.dataset.action === "delete") {
    const name = row.querySelector('[data-field="name"]').value;
    if (confirm(`Obrisati proizvod „${name}“? Ovo se ne može poništiti.`)) {
      if (await run("Proizvod je obrisan.", () => adminRequest(`/api/admin/products/${id}`, "DELETE"))) row.parentElement.remove();
    }
  } else if (button.dataset.action === "remove-photo") {
    if (await run("Slika je uklonjena.", () => adminRequest(`/api/admin/products/${id}/image`, "DELETE"))) showPhoto(row, null);
  }
});

document.addEventListener("change", async (e) => {
  if (e.target.dataset.action !== "photo" || !e.target.files[0]) return;
  const row = e.target.closest(".product-item");
  const id = row.dataset.id;
  const file = e.target.files[0];
  const saved = await run("Slika je sačuvana.", async () => {
    let jpeg;
    try {
      jpeg = await photoToJpeg(file);
    } catch {
      throw new Error("Ova slika se ne može otvoriti. Koristite JPG ili PNG.");
    }
    const response = await fetch(`/api/admin/products/${id}/image`, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: jpeg });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Greška (${response.status})`);
    return data;
  });
  if (saved) showPhoto(row, saved.image);
});

loadProducts().catch(() => { showAdminMessage("Nije moguće učitati proizvode.", "error"); });
