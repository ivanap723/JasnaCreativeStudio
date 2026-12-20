// Services page: a card is drawn for every shown service from GET /api/services (they are edited on the admin page "Usluge").
// Each card shows a carousel of the service's pictures and links to site/service.html?usluga=<id>.
function escapeText(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function cardHtml(s) {
  return `
    <section class="card product-card">
      <div class="card-carousel" data-urls="${escapeText(JSON.stringify(s.photos))}" data-alt="${escapeText(s.title)}, slika"></div>
      <h3 class="card-title">${escapeText(s.title)}</h3>
      ${s.summary ? `<p class="muted">${escapeText(s.summary)}</p>` : "<p></p>"}
      <a class="button" href="/pages/site/service.html?usluga=${encodeURIComponent(s.id)}">Saznaj više</a>
    </section>`;
}

async function showServices() {
  try {
    const response = await fetch("/api/services");
    if (response.ok) {
      const services = await response.json();
      document.getElementById("service-grid").innerHTML = services.map(cardHtml).join("");
      if (typeof initCarousels === "function") initCarousels();   // js/site/card-carousel.js (if it is not loaded yet, it starts them itself)
    }
  } catch {
    // server not reachable: no cards
  }
}
showServices();
