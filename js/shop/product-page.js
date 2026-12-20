// The page of one product (shop/product.html?id=<id>): details from GET /api/products/<id>, a big picture with a row of small ones.
// "Dodaj u korpu" or, when sold out, "Obavesti me kada bude dostupno" (js/shop/notify-popup.js), like on the products page.
const productId = Number(new URLSearchParams(location.search).get("id"));

async function showProduct() {
  const response = await fetch(`/api/products/${productId}`);
  if (!response.ok) {
    document.getElementById("product-missing").hidden = false;
    return;
  }
  const p = await response.json();
  document.title = `${p.name} | Jasna Flower Studio`;
  document.getElementById("product-title").textContent = p.name;
  const dimensions = document.getElementById("product-dimensions");
  dimensions.textContent = p.dimensions ? `Dimenzije: ${p.dimensions}` : "";
  const description = document.getElementById("product-description");
  description.textContent = p.description ? `Opis: ${p.description}` : "";
  dimensions.hidden = !p.dimensions;
  description.hidden = !p.description;
  document.getElementById("product-price").textContent = `€${p.price}`;
  document.getElementById("product-quantity").textContent = `Dostupno: ${p.quantity}`;
  showAction(p);
  showPhotos(p);
  document.getElementById("product-layout").hidden = false;
}

function showAction(p) {
  const slot = document.getElementById("product-action");
  if (!p.available) {
    slot.innerHTML = notifyBoxHtml(`/api/products/${p.id}/notify`, "Poslaćemo vam obaveštenje čim proizvod bude dostupan.");
    return;
  }
  slot.innerHTML = '<button class="button" type="button">Dodaj u korpu</button>';
  slot.querySelector("button").addEventListener("click", async () => {
    // the amount may have changed since the page was opened
    const fresh = await (await fetch(`/api/products/${p.id}`)).json();
    const inCart = (readCart().find((line) => line.id === p.id) || { quantity: 0 }).quantity;
    if (inCart >= fresh.quantity) {
      showMessage("Nema više komada na stanju.", "warning");
      return;
    }
    addToCart(p.id);
    showMessage("Dodato u korpu.", "ok");
  });
}

// The first picture is shown big; a click on a small one shows that one big instead.
function showPhotos(p) {
  const photos = p.photos.length ? p.photos : p.image ? [`/images/products/${encodeURIComponent(p.image)}`] : [];
  const big = document.getElementById("product-big");
  const thumbs = document.getElementById("product-thumbs");
  if (!photos.length) {
    big.hidden = true;
    return;
  }
  big.alt = p.name;
  const select = (index) => {
    big.src = photos[index];
    thumbs.querySelectorAll("button").forEach((button, i) => button.setAttribute("aria-current", String(i === index)));
  };
  photos.forEach((url, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", `Slika ${index + 1}`);
    const img = document.createElement("img");
    img.src = url;
    img.alt = "";
    button.append(img);
    button.addEventListener("click", () => select(index));
    thumbs.append(button);
  });
  select(0);
}

showProduct();
