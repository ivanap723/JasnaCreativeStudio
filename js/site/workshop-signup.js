// Workshop page: shows the workshop (title, fee, places taken) from GET /api/workshops/<id>. the form for the people who
// come is there from the start (one block each, "Dodaj još jednu osobu" adds another); "Dodaj u korpu" puts the workshop in the
// cart with those people (the amount is their number). If the workshop is already in the cart, the form opens filled in,
// so this page is also where the data is edited (the cart's "Izmeni" button leads here).
// The workshop is paid and booked through the cart (js/shop/cart-page.js, server/server.js).
// The workshop id is the data-workshop attribute of the back link (nav.back-links). Load cart.js, validation.js and message.js first.
// The first workshop is this page as it is; a workshop added on the admin page opens it as workshop-signup.html?radionica=<id>.
const workshopId = new URLSearchParams(location.search).get("radionica") || document.querySelector("[data-workshop]").dataset.workshop;
const signupForm = document.getElementById("signup-form");
const peopleBox = document.getElementById("people");
const addPersonButton = document.getElementById("add-person");
const addButton = document.getElementById("add-workshop");
const seats = document.getElementById("seats");
let freePlaces = 0;   // how many people can still be signed up
let canSignup = false;   // false when the workshop is full or finished (or the server cannot be reached)

// A name in one form, so "Ana Petrović" and " ana  petrovic " count as the same (same rule as the server).
function sameNameKey(name) {
  return name.toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "").split(/\s+/).filter(Boolean).join(" ");
}

// Shows how many places are taken, e.g. "Popunjeno: 2/6", and switches the buttons off when the workshop cannot be bought.
async function refreshWorkshop() {
  const response = await fetch(`/api/workshops/${workshopId}`);
  if (!response.ok) throw new Error();
  const { title, price, places, taken, status, date, location: place, description, photos } = await response.json();
  document.title = title;
  showWorkshopDetails({ title, place, description, photos });
  document.getElementById("workshop-price").textContent = price;
  document.getElementById("workshop-date").textContent = status !== "active" ? "/" : date ? date.split("-").reverse().join(".") + "." : "biće naknadno objavljen";   // not available: "/"
  if (status === "finished") {
    seats.textContent = "Radionica trenutno nije dostupna.";
  } else {
    seats.textContent = taken >= places ? `Popunjeno: ${taken}/${places}. Sva mesta su popunjena.` : `Popunjeno: ${taken}/${places}`;
  }
  seats.classList.toggle("note-highlight-strong", status !== "active");   // full or finished: solid pink
  seats.hidden = false;
  freePlaces = places - taken;
  canSignup = status === "active";
  if (!canSignup) signupForm.hidden = true;   // full or finished: no form, but "Obavesti me kada bude dostupno" (js/shop/notify-popup.js)
  document.getElementById("notify-slot").innerHTML = canSignup ? "" : notifyBoxHtml(`/api/workshops/${encodeURIComponent(workshopId)}/notify`, "Poslaćemo vam obaveštenje čim radionica bude dostupna.");
  updatePersonButtons();
}

// The location, description (a blank line starts a new paragraph) and pictures of the workshop, all from the server.
function showWorkshopDetails({ title, place, description, photos }) {
  document.getElementById("workshop-location").textContent = place || "";
  document.getElementById("workshop-description").replaceChildren(...String(description || "").split(/\n\s*\n/).filter((text) => text.trim()).map((text) => {
    const paragraph = document.createElement("p");
    paragraph.style.whiteSpace = "pre-line";
    paragraph.textContent = text.trim();
    return paragraph;
  }));
  const box = document.getElementById("workshop-photos");
  document.getElementById("workshop-pictures").hidden = photos.length === 0;
  if (box.dataset.ready || !photos.length) return;   // the pictures are drawn once
  box.dataset.urls = JSON.stringify(photos);
  box.dataset.alt = `${title}, slika`;
  if (typeof setupPhotoColumns === "function") setupPhotoColumns(box);   // js/shared/photo-columns.js
}

// One block of fields for one person (filled in when editing).
function addPerson(person = {}) {
  const block = document.createElement("fieldset");
  block.className = "order-question person";
  block.innerHTML = `
    <legend></legend>
    <div class="order-fields">
      <label>Ime i prezime <input type="text" name="name" autocomplete="off" required></label>
      <label>Email <input type="email" name="email" autocomplete="off" required></label>
      <label>Telefon <input type="tel" name="phone" autocomplete="off" required></label>
      <div class="button-row"><button class="button" type="button" data-remove-person>Ukloni osobu</button></div>
    </div>`;
  block.elements.name.value = person.name || "";
  block.elements.email.value = person.email || "";
  block.elements.phone.value = person.phone || "";
  setupContactChecks(block.elements.name, block.elements.phone);   // js/shared/validation.js
  peopleBox.append(block);
  updatePersonButtons();
}

// Numbers the blocks and switches "add" / "remove" on or off.
function updatePersonButtons() {
  const blocks = peopleBox.querySelectorAll(".person");
  blocks.forEach((block, i) => {
    block.querySelector("legend").textContent = blocks.length > 1 ? `Osoba ${i + 1}` : "Podaci o učesniku";
    block.querySelector("[data-remove-person]").hidden = blocks.length < 2;   // only an additional person can be removed
  });
  addPersonButton.disabled = blocks.length >= freePlaces;
}

// Shows the form: with the people already in the cart, or with one empty block.
function openSignup() {
  if (!peopleBox.children.length) {
    const line = workshopCartLine(workshopId);
    if (line && Array.isArray(line.people) && line.people.length) line.people.forEach(addPerson);
    else addPerson();
  }
  addButton.textContent = workshopCartLine(workshopId) ? "Sačuvaj izmene" : "Dodaj u korpu";
  signupForm.hidden = false;
}

refreshWorkshop()
  .then(() => { if (canSignup) openSignup(); })   // filled in when the workshop is already in the cart (the cart's "Izmeni" button leads here)
  .catch(() => {});   // if the server cannot be reached, nothing can be bought: the form stays hidden

addPersonButton.addEventListener("click", () => {
  if (peopleBox.querySelectorAll(".person").length >= freePlaces) {
    showMessage(`Slobodnih mesta ima samo ${freePlaces}.`, "warning");
    return;
  }
  addPerson();
  peopleBox.lastElementChild.elements.name.focus();
});

// "Ukloni osobu" under a person removes that person.
peopleBox.addEventListener("click", (e) => {
  const remove = e.target.closest("[data-remove-person]");
  if (!remove) return;
  remove.closest(".person").remove();
  updatePersonButtons();
});

signupForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (showsViewCart) {   // already added and nothing changed: the button only leads to the cart
    location.href = "/pages/shop/cart.html";
    return;
  }
  const people = [...peopleBox.querySelectorAll(".person")].map((block) => ({
    name: block.elements.name.value.trim(), email: block.elements.email.value.trim(), phone: block.elements.phone.value.trim(),
  }));
  // Two people cannot have the same full name (other details may be shared).
  const keys = people.map((person) => sameNameKey(person.name));
  if (new Set(keys).size < keys.length) {
    showMessage("Dve osobe ne mogu imati isto ime i prezime.", "error");
    return;
  }
  if (people.length > freePlaces) {
    showMessage(`Slobodnih mesta ima samo ${freePlaces}.`, "error");
    return;
  }
  const edited = !!workshopCartLine(workshopId);
  setWorkshopPeople(workshopId, people);
  if (edited) {
    // Edited: show the confirmation, then go back to the cart (the pause lets the message be read).
    showMessage("Izmene su sačuvane.", "ok");
    addButton.disabled = true;
    setTimeout(() => { location.href = "/pages/shop/cart.html"; }, 1200);
    return;
  }
  showMessage("Dodato u korpu.", "ok");
  showViewCartButton();
});

// Right after "Dodaj u korpu" the button becomes "Pogledaj korpu" (it opens the cart). Changing anything in the form
// (a field, another person, removing a person) makes it "Sačuvaj izmene" again, so the change is not lost.
let showsViewCart = false;
function showViewCartButton() {
  showsViewCart = true;
  addButton.textContent = "Pogledaj korpu";
}
function formChanged() {
  if (!showsViewCart) return;
  showsViewCart = false;
  addButton.textContent = "Sačuvaj izmene";
}
signupForm.addEventListener("input", formChanged);
addPersonButton.addEventListener("click", formChanged);
peopleBox.addEventListener("click", (e) => { if (e.target.closest("[data-remove-person]")) formChanged(); });
