// Products page: shows the product list and filters it (search text from ?q= or the filter bar, highest price, availability, sorting).
// The list itself is in the database (edited on the admin page; loaded from /api/products).
let PRODUCTS = null;   // null until the first load
const PRODUCTS_REFRESH_SECONDS = 10;   // how often the amounts are asked for again

function renderProducts(products) {
  const list = document.getElementById("product-list");
  const empty = document.getElementById("empty-state");
  empty.hidden = products.length > 0;
  list.innerHTML = products
    .map(
      (p) => `
      <li class="card product-card${p.available ? "" : " product-sold-out"}">
        ${p.available ? "" : '<span class="sold-out-tag">Rasprodato</span>'}
        ${productPhotoHtml(p)}
        <h3 class="card-title"><a class="product-link" href="/pages/shop/product.html?id=${p.id}">${escapeText(p.name)}</a></h3>
        <p class="muted product-dimensions">Dimenzije: ${escapeText(p.dimensions)}</p>
        <div class="card-foot">
          <p class="muted">Dostupno: ${p.quantity}</p>
          <p class="product-price price-tag">€${p.price}</p>
        </div>
        ${
          p.available
            ? `<button class="button" type="button" data-add="${p.id}">Dodaj u korpu</button>`
            : notifyBoxHtml(`/api/products/${p.id}/notify`, "Poslaćemo vam obaveštenje čim proizvod bude dostupan.")
        }
      </li>`
    )
    .join("");
  if (typeof initCarousels === "function") initCarousels();   // js/site/card-carousel.js
  list.querySelectorAll(".card-carousel-track img").forEach((img) => img.setAttribute("data-zoom", ""));
}

// One photo: the big photo (click to enlarge). Several: a slider (js/site/card-carousel.js) whose pictures can also be enlarged.
function productPhotoHtml(p) {
  const photos = p.photos || [];
  if (photos.length > 1) return `<div class="card-carousel" data-urls="${escapeText(JSON.stringify(photos))}" data-alt="${escapeText(p.name)}, slika"></div>`;
  return p.image ? `<img class="product-photo" data-zoom src="/images/products/${encodeURIComponent(p.image)}" alt="${escapeText(p.name)}" loading="lazy">` : "";
}

// Names and descriptions are typed in the admin: never put them into HTML as they are.
function escapeText(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// "Dodaj u korpu" puts one piece of the product in the cart.
document.getElementById("product-list").addEventListener("click", (e) => {
  const button = e.target.closest("button[data-add]");
  if (!button) return;
  const id = Number(button.dataset.add);
  const product = (PRODUCTS || []).find((p) => p.id === id);
  const inCart = (readCart().find((line) => line.id === id) || { quantity: 0 }).quantity;
  if (!product || inCart >= product.quantity) {
    showMessage("Nema više komada na stanju.", "warning");
    return;
  }
  addToCart(id);
  showMessage("Dodato u korpu.", "ok");
});

// The filter bar (search text, highest price, only available, sorting) applied to the loaded list.
const filterForm = document.getElementById("product-filters");

function filterProducts() {
  const query = filterForm.elements.q.value.trim().toLowerCase();
  const maxPrice = parseFloat(filterForm.elements.max.value);
  const onlyAvailable = filterForm.elements.available.checked;
  const sort = filterForm.elements.sort.value;

  const found = (PRODUCTS || []).filter((p) =>
    (p.name + " " + p.dimensions + " " + p.description).toLowerCase().includes(query) &&
    (Number.isNaN(maxPrice) || maxPrice < 0 || p.price <= maxPrice) &&
    (!onlyAvailable || p.available));
  if (sort === "price-asc") found.sort((a, b) => a.price - b.price);
  if (sort === "price-desc") found.sort((a, b) => b.price - a.price);
  if (sort === "name") found.sort((a, b) => a.name.localeCompare(b.name, "sr"));
  return found;
}

// The price box takes no negative numbers (min="0" alone does not stop typing or pasting a minus sign).
const maxPriceInput = filterForm.elements.max;
maxPriceInput.addEventListener("keydown", (e) => { if (e.key === "-" || e.key === "e" || e.key === "E") e.preventDefault(); });
maxPriceInput.addEventListener("input", () => { if (maxPriceInput.value.includes("-")) maxPriceInput.value = maxPriceInput.value.replace(/-/g, ""); });

filterForm.addEventListener("input", () => renderProducts(filterProducts()));
filterForm.addEventListener("submit", (e) => e.preventDefault());

filterForm.elements.q.value = new URLSearchParams(location.search).get("q") || "";   // the menu search leads here with ?q=

// Loads the list (with the pieces left) and draws it. Called on page load and then again and again,
// so the amounts follow every order that is processed.
async function loadProducts() {
  const response = await fetch("/api/products");
  if (!response.ok) throw new Error(response.status);
  const products = await response.json();
  if (PRODUCTS && JSON.stringify(products) === JSON.stringify(PRODUCTS)) return;   // nothing changed: leave the page alone
  PRODUCTS = products;
  renderProducts(filterProducts());
}

loadProducts().catch(() => {
  document.getElementById("empty-state").hidden = false;   // server not reachable
});
setInterval(() => { if (!document.hidden) loadProducts().catch(() => {}); }, PRODUCTS_REFRESH_SECONDS * 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadProducts().catch(() => {}); });
