// Photo slider inside a card. Put <div class="card-carousel" data-folder="offices" data-photos="1,9,10,13" data-alt="..."></div>
// in the card: the photos are images/gallery/<folder>/<number>.jpg. Or give the picture addresses directly:
// data-urls='["/images/workshops/a.jpg", ...]' (JSON; the workshop cards use this). Arrows or swiping change the picture; it also moves
// on by itself every few seconds (not while the mouse is over it, and not when the visitor prefers reduced motion).
// A card made later by a script calls initCarousels() after adding its carousel.
const SLIDE_SECONDS = 4;

// The picture addresses of a carousel box.
function carouselPhotos(box) {
  if (box.dataset.urls) return JSON.parse(box.dataset.urls);
  return box.dataset.photos.split(",").map((n) => n.trim()).filter(Boolean)
    .map((n) => `/images/gallery/${encodeURIComponent(box.dataset.folder)}/${encodeURIComponent(n)}.jpg`);
}

function initCarousels() {
  document.querySelectorAll(".card-carousel:not([data-ready])").forEach(setupCarousel);
}

function setupCarousel(box) {
  box.dataset.ready = "true";
  const photos = carouselPhotos(box);
  box.innerHTML = `
    <div class="card-carousel-track">${photos.map((url, i) =>
      `<img src="${url.replace(/"/g, "&quot;")}" alt="${box.dataset.alt || ""} ${i + 1}" loading="lazy">`).join("")}</div>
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
    const timer = setInterval(() => {
      if (!box.isConnected) clearInterval(timer);   // the page redrew its cards: this slider is gone
      else if (!paused) go(1);
    }, SLIDE_SECONDS * 1000);
  }
}

initCarousels();
