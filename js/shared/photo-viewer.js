// Click on any <img data-zoom> to see it enlarged. Click anywhere, or press Escape, to close.
// Used by the products page and the order page (the gallery has its own viewer in js/site/gallery.js).
const photoViewer = document.createElement("div");
photoViewer.className = "photo-viewer";
photoViewer.setAttribute("role", "dialog");
photoViewer.setAttribute("aria-modal", "true");
photoViewer.hidden = true;
photoViewer.innerHTML = '<img alt="">';
document.body.appendChild(photoViewer);

function closePhotoViewer() {
  photoViewer.hidden = true;
  document.body.classList.remove("photo-viewer-open");
}

document.addEventListener("click", (event) => {
  const photo = event.target.closest("img[data-zoom]");
  if (photo) {
    const big = photoViewer.querySelector("img");
    big.src = photo.src;
    big.alt = photo.alt;
    photoViewer.hidden = false;
    document.body.classList.add("photo-viewer-open");   // stops the page scrolling behind
  } else if (!photoViewer.hidden) {
    closePhotoViewer();
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !photoViewer.hidden) closePhotoViewer();
});
