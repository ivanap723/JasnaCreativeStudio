// Photo slider inside a card. Put <div class="card-carousel" data-folder="new-year" data-photos="3,21,15,11,8" data-alt="..."></div>
// in the card: the photos are images/gallery/<folder>/<number>.jpg. Arrows or swiping change the picture; it also moves
// on by itself every few seconds (not while the mouse is over it, and not when the visitor prefers reduced motion).
const SLIDE_SECONDS = 4;

document.querySelectorAll(".card-carousel").forEach((box) => {
  const photos = box.dataset.photos.split(",").map((n) => n.trim()).filter(Boolean);
  box.innerHTML = `
    <div class="card-carousel-track">${photos.map((n, i) =>
      `<img src="../images/gallery/${encodeURIComponent(box.dataset.folder)}/${encodeURIComponent(n)}.jpg" alt="${box.dataset.alt || ""} ${i + 1}" loading="lazy">`).join("")}</div>
    <button class="card-carousel-arrow card-carousel-prev" type="button" aria-label="Prethodna slika">&#8249;</button>
    <button class="card-carousel-arrow card-carousel-next" type="button" aria-label="Sledeća slika">&#8250;</button>`;
  const track = box.querySelector(".card-carousel-track");

  // Moves one picture; wraps around at the ends.
  function go(direction) {
    const width = track.clientWidth;
    const last = (photos.length - 1) * width;
    let target = track.scrollLeft + direction * width;
    if (target > last + 1) target = 0;
    if (target < -1) target = last;
    track.scrollTo({ left: target, behavior: "smooth" });
  }
  box.querySelector(".card-carousel-prev").addEventListener("click", () => go(-1));
  box.querySelector(".card-carousel-next").addEventListener("click", () => go(1));

  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    let paused = false;
    box.addEventListener("mouseenter", () => { paused = true; });
    box.addEventListener("mouseleave", () => { paused = false; });
    box.addEventListener("focusin", () => { paused = true; });
    box.addEventListener("focusout", () => { paused = false; });
    setInterval(() => { if (!paused) go(1); }, SLIDE_SECONDS * 1000);
  }
});
