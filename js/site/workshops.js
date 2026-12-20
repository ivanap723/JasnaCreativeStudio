// Workshops page: a card is drawn for every workshop from GET /api/workshops (the data is in server/routes/workshops.js, the
// pictures and new workshops are managed on the admin page "Radionice"). The card shows a carousel of the workshop's pictures.
function escapeText(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function cardHtml(w) {
  return `
    <section class="card product-card" data-workshop="${escapeText(w.id)}">
      <div class="card-carousel" data-urls="${escapeText(JSON.stringify(w.photos))}" data-alt="${escapeText(w.title)}, slika"></div>
      <h3 class="card-title" data-workshop-title></h3>
      <div class="workshop-card-info">
        <p class="muted">Broj mesta: <span data-workshop-places></span></p>
        <p class="muted">Datum: <span data-workshop-date></span></p>
        <p class="muted clamp" title="${escapeText(w.location || "")}">Lokacija: ${escapeText(w.location || "")}</p>
      </div>
      <div class="card-foot"><p><strong>Kotizacija: <span class="price-tag"><span data-workshop-price></span>€</span></strong></p></div>
      <a class="button" href="/pages/site/workshop-signup.html?radionica=${encodeURIComponent(w.id)}">Saznaj više</a>
    </section>`;
}

async function fillCard(card) {
  try {
    const response = await fetch(`/api/workshops/${encodeURIComponent(card.dataset.workshop)}`);
    if (!response.ok) throw new Error();
    const { title, price, places, taken, date, status } = await response.json();
    card.querySelector("[data-workshop-title]").textContent = title;
    card.querySelector("[data-workshop-places]").textContent = `${taken}/${places}`;   // taken places out of all, e.g. 5/6
    card.querySelector("[data-workshop-price]").textContent = price;
    // Full or finished: no date on the card, just "/".
    const dateText = card.querySelector("[data-workshop-date]");
    dateText.textContent = status !== "active" ? "/" : date ? date.split("-").reverse().join(".") + "." : "biće naknadno objavljen";
  } catch {
    card.hidden = true;   // server not reachable: no half-empty card
  }
}

async function showWorkshops() {
  try {
    const response = await fetch("/api/workshops");
    if (response.ok) {
      const workshops = await response.json();
      document.getElementById("workshop-grid").innerHTML = workshops.map(cardHtml).join("");
      if (typeof initCarousels === "function") initCarousels();   // js/site/card-carousel.js (if it is not loaded yet, it starts them itself)
    }
  } catch {
    // server not reachable: no cards
  }
  document.querySelectorAll("[data-workshop]").forEach(fillCard);
}
showWorkshops();
