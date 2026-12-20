// Cart page: shows what is in the cart (from this browser) with current names and prices from
// GET /api/products and GET /api/workshops, lets the buyer change amounts, and sends the whole cart as one order,
// then goes to the payment page.
// The buyer fields are added by js/shop/order-details.js.
const form = document.getElementById("order-form");
let products = [];
let workshops = [];
let pending = null;   // an order waiting for its card payment: { reference, url, order_id, total, deadline }

function escapeText(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Cart lines joined with their product or workshop: { product, quantity } or { workshop, quantity: number of people, people }.
// Lines whose product was deleted, hidden or sold out (or bought down to fewer pieces: the amount is lowered), or whose workshop is full or finished, are dropped.
function cartLines() {
  const lines = [];
  for (const line of readCart()) {
    if (line.workshop) {
      const workshop = workshops.find((w) => w.id === line.workshop && (pending || w.status === "active"));
      const people = Array.isArray(line.people) ? line.people : [];
      // Dropped when nobody is signed up or there are no longer enough free places.
      if (workshop && people.length > 0 && (pending || people.length <= workshop.places - workshop.taken)) lines.push({ workshop, quantity: people.length, people });
    } else {
      // While an order waits for payment its pieces are held (so they look sold out): the cart is shown as it is.
      const product = products.find((p) => p.id === line.id && (pending || p.available));
      if (product) lines.push({ product, quantity: pending ? line.quantity : Math.min(line.quantity, product.quantity) });   // not more than is left
    }
  }
  return lines;
}

// How the lines are kept in the browser (see js/shop/cart.js).
function storedCart(lines) {
  return lines.map(({ product, workshop, quantity, people }) => (workshop ? { workshop: workshop.id, quantity, people } : { id: product.id, quantity }));
}

function lineHtml({ product: p, workshop: w, quantity, people }) {
  if (w) {
    const names = people.map((person) =>
      `<li>${escapeText(person.name)}</li>`).join("");
    return `
      <li class="cart-line" data-workshop="${escapeText(w.id)}">
        <span class="cart-line-title"><a class="cart-line-link" href="/pages/site/workshop-signup.html?radionica=${encodeURIComponent(w.id)}">${escapeText(w.title)}</a></span>
        <span class="cart-line-name"><small>Radionica · €${w.price} po osobi · broj osoba: ${quantity}</small>
          <small><ul class="cart-people">${names}</ul></small></span>
        <span class="cart-line-sum price-tag">€${Math.round(w.price * quantity * 100) / 100}</span>
        <a class="button" href="/pages/site/workshop-signup.html?${w.custom ? `radionica=${encodeURIComponent(w.id)}&` : ""}izmena">Izmeni</a>
        <button class="button" type="button" data-remove>Ukloni</button>
      </li>`;
  }
  return `
      <li class="cart-line" data-id="${p.id}">
        <span class="cart-line-title"><a class="cart-line-link" href="/pages/shop/product.html?id=${p.id}">${escapeText(p.name)}</a></span>
        ${p.image ? `<img src="/images/products/${encodeURIComponent(p.image)}" alt="${escapeText(p.name)}" data-zoom>` : ""}
        <span class="cart-quantity">
          <button type="button" data-change="-1" aria-label="Manje"${quantity <= 1 ? " disabled" : ""}>&minus;</button>
          <span aria-live="polite">${quantity}</span>
          <button type="button" data-change="1" aria-label="Više">+</button>
        </span>
        <span class="cart-line-sum price-tag">€${Math.round(p.price * quantity * 100) / 100}</span>
        <button class="button" type="button" data-remove>Ukloni</button>
      </li>`;
}

// "Možda vas zanima": up to SUGGESTED_PRODUCTS of the newest available products and the open workshops that are not in the cart.
const SUGGESTED_PRODUCTS = 3;
function renderSuggestions() {
  const inCart = new Set(readCart().map((line) => line.workshop || line.id));
  const suggestedProducts = products.filter((p) => p.available && !inCart.has(p.id)).slice(-SUGGESTED_PRODUCTS).reverse();
  const suggestedWorkshops = workshops.filter((w) => w.status === "active" && !inCart.has(w.id) && w.places - w.taken > 0);
  const list = document.getElementById("suggestion-list");
  list.innerHTML =
    suggestedProducts.map((p) => `
      <li class="suggestion">
        ${p.image ? `<img src="/images/products/${encodeURIComponent(p.image)}" alt="${escapeText(p.name)}" data-zoom loading="lazy">` : ""}
        <strong>${escapeText(p.name)}</strong>
        <span class="suggestion-price price-tag">€${p.price}</span>
        <button class="button" type="button" data-suggest-add="${p.id}">Dodaj u korpu</button>
      </li>`).join("") +
    suggestedWorkshops.map((w) => `
      <li class="suggestion">
        ${w.image_url ? `<img src="${encodeURI(w.image_url)}" alt="${escapeText(w.title)}" data-zoom loading="lazy">` : ""}
        <strong>${escapeText(w.title)}</strong>
        <span class="suggestion-price price-tag">€${w.price}</span>
        <a class="button" href="/pages/site/workshop-signup.html${w.custom ? `?radionica=${encodeURIComponent(w.id)}` : ""}">Saznaj više</a>
      </li>`).join("");
  document.getElementById("cart-suggestions").hidden = Boolean(pending);   // an order is waiting for its payment: the cart is only looked at
}

// "Dodaj u korpu" on a suggested product.
document.getElementById("suggestion-list").addEventListener("click", (e) => {
  const button = e.target.closest("[data-suggest-add]");
  if (!button) return;
  addToCart(Number(button.dataset.suggestAdd));
  showMessage("Dodato u korpu.", "ok");
  lastSeen = null;
  refreshCart().catch(() => {});
});

function renderCart() {
  const lines = cartLines();
  document.getElementById("cart-empty").hidden = lines.length > 0;
  document.getElementById("cart-content").hidden = lines.length === 0;
  form.hidden = lines.length === 0 || Boolean(pending);   // the order is already placed: pay it or cancel it first
  document.getElementById("pending-payment").hidden = !pending;
  document.getElementById("cart-lines").classList.toggle("locked", Boolean(pending));
  if (pending) {
    document.getElementById("pending-order").textContent = pending.order_id;
    document.getElementById("pending-total").textContent = `€${pending.total}`;
    document.getElementById("pending-continue").href = pending.url;
  }
  showProductFields(cartHasProducts());   // pickup / delivery and date only when there are products (js/shop/order-details.js)

  renderSuggestions();
  document.getElementById("cart-lines").innerHTML = lines.map(lineHtml).join("");
  const total = lines.reduce((sum, { product, workshop, quantity }) => sum + (workshop ? workshop.price * quantity : product.price * quantity), 0);
  document.getElementById("cart-total").textContent = `€${Math.round(total * 100) / 100}`;
}

// Asks the server how the order that waits for payment is doing (its reference is kept in this browser).
// Paid: the cart is emptied. Time ran out or cancelled: the cart stays so the buyer can order again.
async function loadPending() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(PENDING_PAYMENT_KEY)); } catch { saved = null; }
  if (!saved?.reference) { pending = null; return; }
  const response = await fetch(`/api/payments/${encodeURIComponent(saved.reference)}`);
  if (!response.ok && response.status !== 404) throw new Error();
  const payment = response.ok ? await response.json() : null;
  if (payment && ["unpaid", "failed"].includes(payment.payment_status) && payment.seconds_left > 0) {
    pending = { reference: saved.reference, url: saved.url, order_id: payment.order_id, total: payment.total, deadline: Date.now() + payment.seconds_left * 1000 };
    return;
  }
  localStorage.removeItem(PENDING_PAYMENT_KEY);
  const wasPending = pending !== null;
  pending = null;
  if (payment?.payment_status === "paid") writeCart([]);
  else if (wasPending || payment) showMessage("Vreme za plaćanje je isteklo i porudžbina je otkazana. Možete ponovo poručiti.", "warning");
}

// Counts down the time left to pay, shown in the "payment not finished" box.
setInterval(() => {
  if (!pending) return;
  const left = Math.max(0, Math.round((pending.deadline - Date.now()) / 1000));
  document.getElementById("pending-timer").textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  if (left === 0) refreshCart().catch(() => {});
}, 1000);

// "Otkaži plaćanje i izmeni korpu": the held order is cancelled (stock given back), then the cart can be changed and ordered again.
document.getElementById("pending-cancel").addEventListener("click", async () => {
  if (!pending) return;
  try {
    const response = await fetch(`/api/payments/${encodeURIComponent(pending.reference)}/cancel`, { method: "POST" });
    if (!response.ok && response.status !== 409) throw new Error();
  } catch {
    showMessage("Otkazivanje nije uspelo. Pokušajte ponovo.", "error");
    return;
  }
  localStorage.removeItem(PENDING_PAYMENT_KEY);
  pending = null;
  lastSeen = null;
  showMessage("Plaćanje je otkazano. Možete izmeniti korpu i ponovo poručiti.", "ok");
  refreshCart().catch(() => {});
});

// Loads the products and workshops and redraws. Cart lines that are no longer available are removed and amounts
// above the pieces left are lowered, with a note.
let lastSeen = null;
async function refreshCart() {
  await loadPending();
  const [productsResponse, workshopsResponse] = await Promise.all([fetch("/api/products"), fetch("/api/workshops")]);
  if (!productsResponse.ok || !workshopsResponse.ok) throw new Error();
  products = await productsResponse.json();
  workshops = await workshopsResponse.json();
  const available = cartLines();
  if (JSON.stringify(storedCart(available)) !== JSON.stringify(readCart().map(({ id, quantity, workshop, people }) => (workshop ? { workshop, quantity, people } : { id, quantity })))) {
    writeCart(storedCart(available));
    showMessage("Neke stavke su rasprodate ili ih je ostalo manje, pa je korpa ažurirana.", "warning");
  }
  const snapshot = JSON.stringify([products, workshops, readCart(), pending?.reference]);
  if (snapshot === lastSeen) return;   // nothing changed: leave the page alone
  lastSeen = snapshot;
  renderCart();
}
refreshCart().catch(() => {
  document.getElementById("cart-empty").textContent = "Korpa trenutno nije dostupna. Pokušajte kasnije.";
  document.getElementById("cart-empty").hidden = false;
});

// Check again every few seconds (and when the tab is shown again), so a sold-out item disappears before the buyer pays.
const CART_REFRESH_SECONDS = 10;
setInterval(() => { if (!document.hidden) refreshCart().catch(() => {}); }, CART_REFRESH_SECONDS * 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshCart().catch(() => {}); });

document.getElementById("cart-lines").addEventListener("click", (e) => {
  const row = e.target.closest(".cart-line");
  if (!row) return;
  if (row.dataset.workshop) {   // a workshop place: it can only be removed
    if (e.target.closest("[data-remove]")) { removeWorkshopFromCart(row.dataset.workshop); renderCart(); }
    return;
  }
  const id = Number(row.dataset.id);
  const current = (readCart().find((l) => l.id === id) || { quantity: 0 }).quantity;
  const change = e.target.closest("[data-change]");
  if (change) {
    if (current + Number(change.dataset.change) < 1) return;   // at least 1: "Ukloni" removes the line
    const product = products.find((p) => p.id === id);
    if (product && current + Number(change.dataset.change) > product.quantity) {
      showMessage(`Na stanju ima samo ${product.quantity} kom.`, "warning");
      return;
    }
    setCartQuantity(id, current + Number(change.dataset.change));
  }
  else if (e.target.closest("[data-remove]")) setCartQuantity(id, 0);
  else return;
  renderCart();
  lastSeen = null;
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const items = readCart().map((line) => (line.workshop ? { workshop_id: line.workshop, people: line.people } : { product_id: line.id, quantity: line.quantity }));
  let order;
  try {
    order = await sendOrder({ items, ...readOrderDetails(form) });
  } catch (error) {
    showMessage(error.message, "error");
    refreshCart().catch(() => {});   // the refusal may be because something just sold out
    return;
  }
  if (!order.payment_url) {   // pay on delivery: the order is final, the cart is emptied
    writeCart([]);   // pay on delivery: nothing to pay now, the e-mail has all the details
    renderCart();
    form.reset();
    document.getElementById("cart-empty").hidden = true;   // the thank-you replaces "Korpa je prazna"
    document.getElementById("order-thanks").hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  // The order is saved (and its stock reserved): go and pay for it (js/shop/pay-test.js). The cart is kept until the
  // payment succeeds, so going back from the payment page shows the cart again with a "payment not finished" box.
  localStorage.setItem(PENDING_PAYMENT_KEY, JSON.stringify({ reference: new URL(order.payment_url, location.href).searchParams.get("ref"), url: order.payment_url }));
  location.href = order.payment_url;
});
