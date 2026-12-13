// Renders the shared header + menu bar on every page.
// To add a page to the menu, add one line to MENU_ITEMS.
const SITE_NAME = "Jasna Flower Studio";   // also STUDIO_NAME in server/lib/config.js (e-mails)

// The cart lives in this browser (localStorage) as [{ id, quantity }]. The menu shows how many pieces it holds;
// js/shop/cart.js (add / change / remove) calls updateCartCount() after every change.
const CART_KEY = "jasna-cart";
// An order that waits for its card payment: { reference, url }. The cart is kept until the payment succeeds.
const PENDING_PAYMENT_KEY = "jasna-pending-payment";
function cartPieces() {
  try {
    const cart = JSON.parse(localStorage.getItem(CART_KEY));
    return Array.isArray(cart) ? cart.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0) : 0;
  } catch {
    return 0;
  }
}
function updateCartCount() {
  const badge = document.getElementById("cart-count");
  if (!badge) return;
  const pieces = cartPieces();
  badge.textContent = pieces;
  badge.hidden = pieces === 0;
}

const MENU_ITEMS = [
  { label: "Početna", href: "/pages/index.html" },
  { label: "Galerija", href: "/pages/site/gallery.html" },
  { label: "Proizvodi", href: "/pages/shop/products.html" },
  { label: "Usluge", href: "/pages/site/services.html" },
  { label: "Radionice", href: "/pages/site/workshops.html" },
  { label: "Kontakt", href: "/pages/site/contact.html" },
  { label: "Korpa", href: "/pages/shop/cart.html", cart: true },
];

// The page address, e.g. "/pages/shop/cart.html": the menu links are written the same way, so they match.
function currentPage() {
  return location.pathname === "/" ? "/pages/index.html" : location.pathname;
}

function renderMenuLinks() {
  return MENU_ITEMS.map((item) => {
    const current = item.href === currentPage() ? ' aria-current="page"' : "";
    const badge = item.cart ? ' <span id="cart-count" class="cart-count" hidden></span>' : "";
    return `<li><a href="${item.href}"${current}>${item.label}${badge}</a></li>`;
  }).join("");
}

function renderHeader() {
  const searchTerm = new URLSearchParams(location.search).get("q") || "";
  document.getElementById("site-header").innerHTML = `
    <header>
      <h1 class="site-title">${SITE_NAME}</h1>
      <nav class="menu-bar" aria-label="Main">
        <ul class="menu-links">${renderMenuLinks()}</ul>
        <form class="search-form" role="search" action="/pages/shop/search.html" method="get">
          <input type="search" name="q" aria-label="Pretraga sajta" placeholder="Pretraga…">
          <button class="button" type="submit">Pretraži</button>
        </form>
      </nav>
    </header>`;
  document.querySelector(".search-form input").value = searchTerm;
}

// Big page titles (Home, Gallery) start exactly under the "Products" menu link.
// CSS reads the position from --title-left. On phones the menu wraps, so we skip it there.
function alignTitleWithProductsLink() {
  const link = document.querySelector('.menu-links a[href$="/pages/shop/products.html"]');
  if (!link) return;
  const isWide = window.innerWidth > 768;
  document.documentElement.style.setProperty("--title-left", isWide ? `${link.getBoundingClientRect().left}px` : "");
}

renderHeader();
updateCartCount();
window.addEventListener("storage", updateCartCount);   // the cart was changed in another tab
alignTitleWithProductsLink();
window.addEventListener("resize", alignTitleWithProductsLink);
document.fonts.ready.then(alignTitleWithProductsLink);   // menu moves a little once the web font loads
