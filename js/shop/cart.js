// Cart helpers shared by the products page and the cart page. The cart is stored in this browser
// (localStorage, key CART_KEY from js/shared/layout.js). A product line is { id, quantity }, a workshop is { workshop: "<workshop id>", quantity: <number of people>, people: [{ name, email, phone }] }.
// The server checks everything again when the order is sent.
const MAX_CART_QUANTITY = 20;   // same as MAX_ITEM_QUANTITY in server/lib/config.js

function readCart() {
  try {
    const cart = JSON.parse(localStorage.getItem(CART_KEY));
    return Array.isArray(cart)
      ? cart.filter((line) => (Number.isInteger(line.id) || typeof line.workshop === "string") && Number.isInteger(line.quantity) && line.quantity > 0)
      : [];
  } catch {
    return [];
  }
}

function writeCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  updateCartCount();
}

// Adds one piece of a product.
function addToCart(id) {
  const cart = readCart();
  const line = cart.find((l) => l.id === id);
  if (line) line.quantity = Math.min(line.quantity + 1, MAX_CART_QUANTITY);
  else cart.push({ id, quantity: 1 });
  writeCart(cart);
}

// Sets the number of pieces of a product (0 removes it).
function setCartQuantity(id, quantity) {
  const cart = readCart();
  const line = cart.find((l) => l.id === id);
  if (quantity <= 0) writeCart(cart.filter((l) => l.id !== id));
  else if (line) {   // change in place so the line keeps its position
    line.quantity = Math.min(quantity, MAX_CART_QUANTITY);
    writeCart(cart);
  } else writeCart([...cart, { id, quantity: Math.min(quantity, MAX_CART_QUANTITY) }]);
}

// Workshops: a workshop is in the cart once or not at all; its line holds the people who come
// ({ name, email, phone }) and the amount is their number.
function workshopCartLine(workshopId) {
  return readCart().find((line) => line.workshop === workshopId);
}

// Puts the workshop in the cart with these people (replaces the earlier line, so it is also used to edit).
function setWorkshopPeople(workshopId, people) {
  writeCart([...readCart().filter((line) => line.workshop !== workshopId), { workshop: workshopId, quantity: people.length, people }]);
}

function removeWorkshopFromCart(workshopId) {
  writeCart(readCart().filter((line) => line.workshop !== workshopId));
}

// Does the cart hold any product (not only workshop places)? Then pickup / delivery and a date are needed.
function cartHasProducts() {
  return readCart().some((line) => Number.isInteger(line.id));
}
