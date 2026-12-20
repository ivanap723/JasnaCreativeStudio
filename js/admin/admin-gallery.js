// Admin page "Galerija": for every album (carousel) choose which photos are shown: add, remove and move them.
// Everything is saved as soon as you click (there is no "Sačuvaj"). Only the album that changed is redrawn.
const MAX_PHOTOS = 60;   // same as GALLERY_MAX_PHOTOS in server/lib/config.js

function summaryHtml(album) {
  return `
    ${album.photos[0] ? `<img class="product-thumb" src="${escapeHtml(album.photos[0].url)}" alt="">` : '<span class="product-thumb-empty"></span>'}
    <span class="product-summary-name">${escapeHtml(album.title)}</span>
    <span class="product-tag ${album.photos.length ? "product-tag-visible" : "product-tag-hidden"}">${album.photos.length ? `${album.photos.length} slika` : "Nema slika"}</span>`;
}

function photosHtml(photos) {
  return `
    ${photos.length < MAX_PHOTOS
      ? `<label class="button">Dodaj slike <input type="file" accept="image/*" multiple hidden data-add-gallery-photos></label>`
      : `<p class="muted">Najviše ${MAX_PHOTOS} slika.</p>`}
    ${photos.length === 0 ? '<p class="muted">Nema slika. Album se ne prikazuje na sajtu bez slike.</p>' : ""}
    <ul class="workshop-photo-list">${photos.map((photo, i) => `
      <li><img src="${escapeHtml(photo.url)}" alt="Slika ${i + 1}" loading="lazy">
        <div class="gallery-photo-buttons">
          <button class="button" type="button" data-move="-1" data-photo="${photo.id}" aria-label="Pomeri ulevo"${i === 0 ? " disabled" : ""}>&larr;</button>
          <button class="button" type="button" data-move="1" data-photo="${photo.id}" aria-label="Pomeri udesno"${i === photos.length - 1 ? " disabled" : ""}>&rarr;</button>
          <button class="button" type="button" data-remove-photo="${photo.id}">Ukloni</button>
        </div></li>`).join("")}
    </ul>`;
}

function albumHtml(album) {
  return `
    <details class="product-item" data-id="${album.id}">
      <summary>${summaryHtml(album)}</summary>
      <div class="product-body admin-form">
        <section class="admin-form-photos"><h4 class="photos-title">Slike</h4><div class="admin-form-photos-box"><div class="workshop-photos gallery-photos">${photosHtml(album.photos)}</div></div></section>
      </div>
    </details>`;
}

function draw(row) {
  row.querySelector(".gallery-photos").innerHTML = photosHtml(row.photos);
  row.querySelector("summary").innerHTML = summaryHtml({ title: row.title, photos: row.photos });
}

async function loadAlbums() {
  const albums = await adminRequest("/api/admin/gallery");
  const list = document.getElementById("album-list");
  list.innerHTML = albums.map((album) => `<li>${albumHtml(album)}</li>`).join("");
  list.querySelectorAll(".product-item").forEach((row, i) => { row.photos = albums[i].photos; row.title = albums[i].title; });
}

// Runs a server action with the "Čuvanje…" / result messages; returns true when it worked.
async function run(doneText, action) {
  showAdminMessage("Čuvanje…", "info");
  try {
    await action();
    showAdminMessage(doneText, "ok");
    return true;
  } catch (error) {
    showAdminMessage(error.message, "error");
    return false;
  }
}

document.addEventListener("click", async (e) => {
  const button = e.target.closest("button");
  const row = e.target.closest(".product-item");
  if (!button || !row) return;
  const id = row.dataset.id;

  if (button.dataset.removePhoto !== undefined) {
    const photoId = Number(button.dataset.removePhoto);
    if (await run("Slika je uklonjena.", () => adminRequest(`/api/admin/gallery/${id}/photos/${photoId}`, "DELETE"))) {
      row.photos = row.photos.filter((photo) => photo.id !== photoId);
      draw(row);
    }
  } else if (button.dataset.move !== undefined) {
    const from = row.photos.findIndex((photo) => photo.id === Number(button.dataset.photo));
    const to = from + Number(button.dataset.move);
    if (from < 0 || to < 0 || to >= row.photos.length) return;
    const moved = [...row.photos];
    moved.splice(to, 0, moved.splice(from, 1)[0]);
    if (await run("Redosled je sačuvan.", () => adminRequest(`/api/admin/gallery/${id}/order`, "PUT", { ids: moved.map((photo) => photo.id) }))) {
      row.photos = moved;
      draw(row);
    }
  }
});

// Chosen pictures are shrunk to JPEG (photoToJpeg, admin-common.js) and uploaded one by one.
document.addEventListener("change", async (e) => {
  if (e.target.dataset.addGalleryPhotos === undefined || !e.target.files.length) return;
  const row = e.target.closest(".product-item");
  const files = [...e.target.files];
  showAdminMessage("Čuvanje…", "info");
  try {
    for (const file of files) {
      if (row.photos.length >= MAX_PHOTOS) throw new Error(`Album može imati najviše ${MAX_PHOTOS} slika.`);
      let jpeg;
      try {
        jpeg = await photoToJpeg(file);
      } catch {
        throw new Error("Ova slika se ne može otvoriti. Koristite JPG ili PNG.");
      }
      const response = await fetch(`/api/admin/gallery/${row.dataset.id}/photos`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: jpeg });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Greška (${response.status})`);
      row.photos.push(data.photo);
      draw(row);
    }
    showAdminMessage(files.length > 1 ? "Slike su sačuvane." : "Slika je sačuvana.", "ok");
  } catch (error) {
    showAdminMessage(error.message, "error");
    draw(row);
  }
});

loadAlbums().catch(() => { showAdminMessage("Nije moguće učitati galeriju.", "error"); });
