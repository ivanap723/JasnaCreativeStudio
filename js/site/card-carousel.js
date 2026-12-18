// Photo slider inside a card. Put <div class="card-carousel" data-folder="new-year" data-photos="3,21,15,11,8" data-alt="..."></div>
// in the card: the photos are images/gallery/<folder>/<number>.jpg. Arrows or swiping change the picture; it also moves
// on by itself every few seconds (not while the mouse is over it, and not when the visitor prefers reduced motion).
const SLIDE_SECONDS = 4;

document.querySelectorAll(".card-carousel").forEach((box) => {
  const photos = box.dataset.photos.split(",").map((n) => n.trim()).filter(Boolean);
  box.innerHTML = `
    <div class="card-carousel-track">${photos.map((n, i) =>
      `<img src="/images/gallery/${encodeURIComponent(box.dataset.folder)}/${encodeURIComponent(n)}.jpg" alt="${box.dataset.alt || ""} ${i + 1}" loading="lazy">`).join("")}</div>
    <button class="card-carousel-arrow card-carousel-prev" type="button" aria-label="Prethodna slika">&#8249;</button>
    <button class="card-carousel-arrow card-carousel-next" type="button" aria-label="Sledeća slika">&#8250;</button>`;
  const track = box.querySelector(".card-carousel-track");

  // Endless loop: a copy of the first picture sits after the last one. Going forward from the last picture slides on
  // to that copy, and once the slide has stopped the track jumps (unseen) to the real first picture.
  // Going back from the first picture jumps to the copy first, then slides back to the last one.
  const count = photos.length;
  if (count > 1) {
    const copy = track.firstElementChild.cloneNode();
    copy.alt = "";
    copy.setAttribute("aria-hidden", "true");
    track.appendChild(copy);
  }
  let settleTimer;
  track.addEventListener("scroll", () => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      if (count > 1 && Math.round(track.scrollLeft / track.clientWidth) >= count) track.scrollTo({ left: 0, behavior: "instant" });
    }, 120);
  });

  // Moves one picture; wraps around at the ends.
  function go(direction) {
    const width = track.clientWidth;
    let index = Math.round(track.scrollLeft / width);
    if (index >= count) index = 0;   // resting on the copy: it is the first picture
    if (direction < 0 && index === 0 && count > 1) {
      track.scrollTo({ left: count * width, behavior: "instant" });
      index = count;
    }
    track.scrollTo({ left: Math.min(index + direction, count) * width, behavior: "smooth" });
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
