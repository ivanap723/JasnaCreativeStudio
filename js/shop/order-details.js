// Shared by every order page: adds buyer contact details, pickup/delivery choice and the
// wanted date to the order form (just above the buttons). Load it before the page's own order script.
// Needs js/shop/order-rules.js (loadOrderRules): the minimum preparation time comes from the server.

// yyyy-mm-dd (local time) of a date.
function isoDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Today + the preparation time: the earliest selectable date.
function earliestOrderDate(minPreparationHours) {
  return isoDate(new Date(Date.now() + minPreparationHours * 60 * 60 * 1000));
}

// Today + maxOrderMonths months: the latest selectable date (also keeps the year at 4 digits).
function latestOrderDate(maxOrderMonths) {
  const d = new Date();
  d.setMonth(d.getMonth() + maxOrderMonths);
  return isoDate(d);
}

// Pickup / delivery and the date are only needed when the cart has products (not for workshop places only).
// A disabled fieldset is hidden from the buyer, skipped by the browser's checks and not sent.
function showProductFields(show) {
  document.querySelectorAll(".product-only").forEach((fieldset) => {
    fieldset.hidden = !show;
    fieldset.disabled = !show;
  });
}

// Reads the buyer / delivery / date fields that this file adds to the form.
function readOrderDetails(form) {
  const delivery = form.querySelector('input[name="delivery"]:checked');
  return {
    buyer_name: form.elements.buyer_name.value,
    buyer_email: form.elements.buyer_email.value,
    buyer_phone: form.elements.buyer_phone.value,
    delivery: delivery ? delivery.value : "",
    payment_method: form.elements.payment_method.value || "card",   // the chosen radio button, or the hidden field when online payment is off
    address: form.elements.address.value,
    wanted_date: form.elements.wanted_date.value,
  };
}

// Sends the order to the server. Resolves with { id, payment_url } when it was saved; throws an Error with a message
// (in Serbian) when the server refuses it or cannot be reached.
async function sendOrder(order) {
  let response;
  try {
    response = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(order),
    });
  } catch {
    throw new Error("Server nije dostupan. Pokušajte ponovo kasnije.");
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "Došlo je do greške. Pokušajte ponovo.");
  }
  return response.json();
}

async function addOrderDetails() {
  const form = document.getElementById("order-form");
  const { minPreparationHours, maxOrderMonths, onlinePayment } = await loadOrderRules();
  const minDate = earliestOrderDate(minPreparationHours);
  const maxDate = latestOrderDate(maxOrderMonths);

  const details = document.createElement("div");
  details.className = "order-details";
  details.innerHTML = `
    <fieldset class="order-question">
      <legend>Vaši podaci za porudžbinu:</legend>
      <div class="order-fields">
        <label>Ime i prezime <input type="text" name="buyer_name" autocomplete="name" required></label>
        <label>Email <input type="email" name="buyer_email" autocomplete="email" required></label>
        <label>Telefon <input type="tel" name="buyer_phone" autocomplete="tel" required></label>
      </div>
    </fieldset>

    <fieldset class="order-question product-only">
      <legend>Izaberite način preuzimanja proizvoda:</legend>
      <div class="order-fields">
        <label class="choice"><input type="radio" name="delivery" value="preuzimanje" required> Lično preuzimanje</label>
        <label class="choice"><input type="radio" name="delivery" value="dostava"> Dostava</label>
        <label id="address-field" hidden>Adresa za dostavu <input type="text" name="address" autocomplete="street-address"></label>
      </div>
    </fieldset>

    <fieldset class="order-question product-only">
      <legend>Datum preuzimanja / dostave proizvoda:</legend>
      <div class="order-fields">
        <label><input type="date" name="wanted_date" min="${minDate}" max="${maxDate}" required></label>
        <p class="note-highlight">Za pripremu narudžbine potrebno je najmanje ${minPreparationHours} sati. Datum može biti najviše ${maxOrderMonths} meseca unapred. Nedeljom ne radimo.</p>
      </div>
    </fieldset>

    ${onlinePayment ? `
    <fieldset class="order-question">
      <legend>Izaberite način plaćanja porudžbine:</legend>
      <div class="order-fields">
        <label class="choice"><input type="radio" name="payment_method" value="card" checked> Plati odmah karticom</label>
        <label class="choice"><input type="radio" name="payment_method" value="cod"> Plati pouzećem</label>
      </div>
    </fieldset>` : `
    <input type="hidden" name="payment_method" value="cod">
    <p class="note-highlight">Plaćanje je pouzećem: gotovinom pri preuzimanju ili dostavi, a radionice na licu mesta.</p>`}`;
  form.querySelector(".button-row").before(details);

  const addressField = details.querySelector("#address-field");
  const addressInput = addressField.querySelector("input");

  // The address is only asked for (and required) when the buyer picks delivery.
  function updateAddress() {
    const delivery = form.querySelector('input[name="delivery"]:checked');
    const needsAddress = !!delivery && delivery.value === "dostava";
    addressField.hidden = !needsAddress;
    addressInput.required = needsAddress;
  }
  // The submit button says what happens: pay on delivery has no payment step.
  const submitButton = document.getElementById("submit-order");
  function updateSubmitLabel() {
    const cod = form.elements.payment_method.value === "cod";
    if (submitButton) submitButton.textContent = cod ? "Kreiraj porudžbinu" : "Idi na plaćanje";
  }
  form.addEventListener("change", (e) => {
    if (e.target.name === "delivery") updateAddress();
    if (e.target.name === "payment_method") updateSubmitLabel();
  });
  form.addEventListener("reset", () => setTimeout(updateSubmitLabel));
  form.addEventListener("reset", () => setTimeout(updateAddress));
  setupAddressCheck(addressInput);   // street + number + city (js/shared/validation.js)
  setupAddressLookup(addressField);   // "Pronađi adresu" button and matches (js/shop/address-lookup.js)

  // Name and phone checks (js/shared/validation.js, same rules as the server).
  setupContactChecks(form.elements.buyer_name, form.elements.buyer_phone);

  showProductFields(cartHasProducts());   // js/shop/cart.js; the cart page repeats this after every change
  updateSubmitLabel();

  // No Sundays (pickup and delivery): the date picker cannot grey out a weekday, so a Sunday is cleared with a message.
  const isSunday = (iso) => new Date(`${iso}T00:00:00`).getDay() === 0;
  form.elements.wanted_date.addEventListener("change", (e) => {
    if (e.target.value && isSunday(e.target.value)) {
      e.target.value = "";
      showMessage("Nedeljom ne radimo. Izaberite drugi datum.", "error");
    }
  });

  // Safety net for browsers that do not enforce the date minimum themselves.
  form.addEventListener("submit", (e) => {
    const dateInput = form.elements.wanted_date;
    if (!dateInput.disabled && dateInput.value && (dateInput.value < minDate || dateInput.value > maxDate)) {
      e.preventDefault();
      e.stopImmediatePropagation();   // keeps the page script from sending the order
      showMessage(dateInput.value < minDate
        ? `Izaberite datum koji je najmanje ${minPreparationHours} sati od danas.`
        : `Izaberite datum najviše ${maxOrderMonths} meseca unapred.`, "error");
    }
  });
}
addOrderDetails().catch(() => { showMessage("Podaci za porudžbinu trenutno nisu dostupni. Pokušajte kasnije.", "error"); });
