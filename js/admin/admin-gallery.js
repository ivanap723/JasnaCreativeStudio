// Admin page "Galerija": for every album (carousel) choose which photos are shown: add, remove and move them.
// Nothing is saved until you click "Sačuvaj izmene" under the album: until then the changes only exist on this page
// (`row.draft`), and `row.photos` is what the server has. Only the album that changed is redrawn.
const MAX_PHOTOS = 60;   // same as GALLERY_MAX_PHOTOS in server/lib/config.js
let newPhotoCounter = 0;

// One entry of the draft: a saved photo { key, id, url } or a picked one that waits for "Sačuvaj izmene" { key, jpeg, url }.
function savedEntry(photo) { return { key: String(photo.id), id: photo.id, url: photo.url }; }

function hasChanges(row) {
  return row.draft.length !== row.photos.length || row.draft.some((entry, i) => entry.jpeg || entry.id !== row.photos[i].id);
}

function summaryHtml(album) {
  return `
    ${album.photos[0] ? `<img class="product-thumb" src="${escapeHtml(album.photos[0].url)}" alt="">` : '<span class="product-thumb-empty"></span>'}
    <span class="product-summary-name">${escapeHtml(album.title)}</span>
    <span class="product-tag ${album.photos.length ? "product-tag-count" : "product-tag-hidden"}">${album.photos.length ? `${album.photos.length} slika` : "Nema slika"}</span>`;
}

function photosHtml(draft) {
  return `
    ${draft.length < MAX_PHOTOS
      ? `<label class="button">Dodaj slike <input type="file" accept="image/*" multiple hidden data-add-gallery-photos></label>`
      : `<p class="muted">Najviše ${MAX_PHOTOS} slika.</p>`}
    ${draft.length === 0 ? '<p class="muted">Nema slika. Album se ne prikazuje na sajtu bez slike.</p>' : ""}
    <ul class="workshop-photo-list">${draft.map((entry, i) => `
      <li><img src="${escapeHtml(entry.url)}" alt="Slika ${i + 1}" loading="lazy">${entry.jpeg ? ' <span class="muted">Nije sačuvano</span>' : ""}
        <div class="gallery-photo-buttons">
          <button class="button" type="button" data-move="-1" data-photo="${entry.key}" aria-label="Pomeri ulevo"${i === 0 ? " disabled" : ""}>&larr;</button>
          <button class="button" type="button" data-move="1" data-photo="${entry.key}" aria-label="Pomeri udesno"${i === draft.length - 1 ? " disabled" : ""}>&rarr;</button>
          <button class="button" type="button" data-remove-photo="${entry.key}">Ukloni</button>
        </div></li>`).join("")}
    </ul>`;
}

function albumHtml(album) {
  return `
    <details class="product-item" data-id="${album.id}">
      <summary>${summaryHtml(album)}</summary>
      <div class="product-body admin-form">
        <section class="admin-form-photos"><h4 class="photos-title">Slike</h4><div class="admin-form-photos-box"><div class="workshop-photos gallery-photos">${photosHtml(album.photos)}</div></div></section>
        <div class="button-row admin-form-buttons">
          <button class="button" type="button" data-save-album disabled>Sačuvaj izmene</button>
        </div>
      </div>
    </details>`;
}

// Redraws the photos of an album from its draft; the save button works only when something differs from what is saved.
function draw(row) {
  row.querySelector(".gallery-photos").innerHTML = photosHtml(row.draft);
  row.querySelector("summary").innerHTML = summaryHtml({ title: row.title, photos: row.photos });
  row.querySelector("[data-save-album]").disabled = !hasChanges(row);
}

async function loadAlbums() {
  const albums = await adminRequest("/api/admin/gallery");
  const list = document.getElementById("album-list");
  list.innerHTML = albums.map((album) => `<li>${albumHtml(album)}</li>`).join("");
  list.querySelectorAll(".product-item").forEach((row, i) => {
    row.photos = albums[i].photos;
    row.title = albums[i].title;
    row.draft = row.photos.map(savedEntry);
  });
}

// Saves one album: first the removed photos, then the new ones (in the order they were picked), then the final order.
async function saveAlbum(row) {
  const id = row.dataset.id;
  const keptIds = new Set(row.draft.filter((entry) => entry.id).map((entry) => entry.id));
  for (const photo of row.photos) {
    if (!keptIds.has(photo.id)) await adminRequest(`/api/admin/gallery/${id}/photos/${photo.id}`, "DELETE");
  }
  const finalIds = [];
  for (const entry of row.draft) {
    if (entry.id) { finalIds.push(entry.id); continue; }
    const response = await fetch(`/api/admin/gallery/${id}/photos`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: entry.jpeg });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Greška (${response.status})`);
    finalIds.push(data.photo.id);
  }
  if (finalIds.length > 1) await adminRequest(`/api/admin/gallery/${id}/order`, "PUT", { ids: finalIds });
  // Draw from what the server now has, so the page shows the truth.
  const albums = await adminRequest("/api/admin/gallery");
  row.draft.forEach((entry) => { if (entry.jpeg) URL.revokeObjectURL(entry.url); });
  row.photos = albums.find((album) => String(album.id) === id).photos;
  row.draft = row.photos.map(savedEntry);
}

document.addEventListener("click", async (e) => {
  const button = e.target.closest("button");
  const row = e.target.closest(".product-item");
  if (!button || !row) return;

  if (button.dataset.removePhoto !== undefined) {
    const removed = row.draft.find((entry) => entry.key === button.dataset.removePhoto);
    if (removed && removed.jpeg) URL.revokeObjectURL(removed.url);
    row.draft = row.draft.filter((entry) => entry !== removed);
    draw(row);
  } else if (button.dataset.move !== undefined) {
    const from = row.draft.findIndex((entry) => entry.key === button.dataset.photo);
    const to = from + Number(button.dataset.move);
    if (from < 0 || to < 0 || to >= row.draft.length) return;
    row.draft.splice(to, 0, row.draft.splice(from, 1)[0]);
    draw(row);
  } else if (button.dataset.saveAlbum !== undefined) {
    button.disabled = true;
    showAdminMessage("Čuvanje…", "info");
    try {
      await saveAlbum(row);
      showAdminMessage("Izmene su sačuvane.", "ok");
    } catch (error) {
      showAdminMessage(error.message, "error");
    }
    draw(row);
  }
});

// Chosen pictures are shrunk to JPEG (photoToJpeg, admin-common.js) and only shown; they are uploaded by "Sačuvaj izmene".
document.addEventListener("change", async (e) => {
  if (e.target.dataset.addGalleryPhotos === undefined || !e.target.files.length) return;
  const row = e.target.closest(".product-item");
  const files = [...e.target.files];
  try {
    for (const file of files) {
      if (row.draft.length >= MAX_PHOTOS) throw new Error(`Album može imati najviše ${MAX_PHOTOS} slika.`);
      let jpeg;
      try {
        jpeg = await photoToJpeg(file);
      } catch {
        throw new Error("Ova slika se ne može otvoriti. Koristite JPG ili PNG.");
      }
      row.draft.push({ key: `new-${++newPhotoCounter}`, jpeg, url: URL.createObjectURL(jpeg) });
      draw(row);
    }
  } catch (error) {
    showAdminMessage(error.message, "error");
    draw(row);
  }
});

// Leaving the page with changes that were not saved: the browser asks first.
window.addEventListener("beforeunload", (e) => {
  if ([...document.querySelectorAll(".product-item")].some((row) => row.draft && hasChanges(row))) e.preventDefault();
});

loadAlbums().catch(() => { showAdminMessage("Nije moguće učitati galeriju.", "error"); });
