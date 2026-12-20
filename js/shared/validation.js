// Input checks shared by the order, workshop signup and contact forms (the server checks again where there is a server
// part, see server/lib/validation.js). Load it before the script that calls these functions.

// Name: first and last name, two words, each containing a letter.
function setupNameCheck(nameInput) {
  nameInput.addEventListener("input", () => {
    const valid = /^\S*\p{L}\S*\s+\S*\p{L}\S*/u.test(nameInput.value.trim());
    nameInput.setCustomValidity(valid ? "" : "Upišite ime i prezime.");
  });
}

// E-mail: something@something.something (stricter than the browser's own check, which accepts "a@b").
function setupEmailCheck(emailInput) {
  emailInput.addEventListener("input", () => {
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput.value.trim());
    emailInput.setCustomValidity(valid ? "" : "Upišite ispravan email.");
  });
}

// Phone: Serbian mobile, 06x... or +381 6x...; letters and other symbols cannot be typed.
function setupPhoneCheck(phoneInput) {
  phoneInput.placeholder = "064 123 4567";
  phoneInput.addEventListener("input", () => {
    phoneInput.value = phoneInput.value.replace(/[^0-9+\s\-\/()]/g, "");
    const digits = phoneInput.value.replace(/[\s\-\/()]/g, "");
    const valid = /^(\+381|0)6\d{7,8}$/.test(digits);
    phoneInput.setCustomValidity(valid ? "" : "Broj mora počinjati sa 06 ili +381 6 (npr. 064 123 4567).");
  });
}

// Delivery address: a street with a number (or "bb"), a comma, then the city, e.g. "Temerinska 44, Novi Sad" (postal code optional).
function setupAddressCheck(addressInput) {
  addressInput.placeholder = "Ulica i broj, grad";
  addressInput.addEventListener("input", () => {
    const valid = /^(?=[^,]*\p{L})[^,]*(?:\d|\bbb\b)[^,]*(?:,[^,]*)*,\s*(?:\d{4,6}\s*)?\p{L}[^,]*$/iu.test(addressInput.value.trim());
    addressInput.setCustomValidity(valid ? "" : "Adresa mora imati ulicu i broj, pa grad, npr. Temerinska 44, Novi Sad.");
  });
}

// Name and phone together (order and workshop signup forms).
function setupContactChecks(nameInput, phoneInput) {
  setupNameCheck(nameInput);
  setupPhoneCheck(phoneInput);
}
