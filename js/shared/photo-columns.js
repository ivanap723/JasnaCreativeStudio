// Two columns of photos side by side on the workshop page: like the gallery carousels the pictures glide slowly by
// themselves, loop forever and fade out at the top and bottom, but the left column moves up and the right column down.
// Click a picture to see it enlarged (js/shared/photo-viewer.js).
// Put <div class="photo-columns" data-folder="new-year" data-photos="4,21,15,11,8,3,6" data-alt="..."></div> on the page:
// the photos are images/gallery/<folder>/<number>.jpg (they take turns: the 1st left, the 2nd right, ...). Styles: css/site/workshop-page.css.
const COLUMN_SPEED = 30;   // pixels per second (slow, same as the gallery)
const COLUMN_reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

document.querySelectorAll(".photo-columns").forEach((box) => {
  const photos = box.dataset.photos.split(",").map((n) => n.trim()).filter(Boolean);
  const itemHtml = (n, i) =>
    `<figure class="photo-column-item"><img data-zoom src="../images/gallery/${encodeURIComponent(box.dataset.folder)}/${encodeURIComponent(n)}.jpg" alt="${box.dataset.alt || ""} ${i + 1}" ${i < 4 ? "" : 'loading="lazy"'}></figure>`;

  // The left column (index 0) moves up, the right one (index 1) down.
  const columns = [0, 1].map((side) => {
    const column = document.createElement("div");
    column.className = "photo-column";
    column.innerHTML = '<div class="photo-column-track"></div>';
    box.append(column);
    const setHtml = photos.map((n, i) => (i % 2 === side ? itemHtml(n, i) : "")).join("");
    return { track: column.firstElementChild, setHtml, direction: side === 0 ? -1 : 1, offset: 0, setHeight: 1 };
  });

  // Fills each track with enough copies of its photos to loop without a gap.
  function build() {
    for (const column of columns) {
      column.track.innerHTML = column.setHtml;
      column.setHeight = column.track.scrollHeight + parseFloat(getComputedStyle(column.track).rowGap);
      const copies = Math.ceil(box.clientHeight / column.setHeight) + 2;
      column.track.innerHTML = column.setHtml.repeat(copies);
    }
  }
  build();
  new ResizeObserver(build).observe(box);

  let last = performance.now();
  function frame(now) {
    const seconds = (now - last) / 1000;
    last = now;
    for (const column of columns) {
      if (!COLUMN_reduceMotion) column.offset = (column.offset + COLUMN_SPEED * seconds) % column.setHeight;
      // up: from 0 to -setHeight; down: from -setHeight to 0 (the copies make both loops seamless)
      const shift = column.direction === -1 ? -column.offset : column.offset - column.setHeight;
      column.track.style.transform = `translateY(${shift}px)`;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
});
