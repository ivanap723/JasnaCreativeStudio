// Checks of buyer / participant / visitor details, shared by orders, workshop signups and the contact form.
// Never trust the browser: anyone can send anything to the server. The browser versions are in js/shared/validation.js.
const { MAX_LENGTH } = require("./config");

// Trimmed text, cut to `max` characters ("" when it is not text at all).
function cleanText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

// At least two words, each containing a letter (so "123" or "1 2" are refused).
const NAME_PATTERN = /^\S*\p{L}\S*\s+\S*\p{L}\S*/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Serbian mobile number: 06x xxx xxxx or +381 6x xxx xxxx (spaces, dashes, slashes and brackets are ignored).
const PHONE_PATTERN = /^(\+381|0)6\d{7,8}$/;

// A delivery address: "Street 5, 21000 City" at least: a street with a number (or "bb"), a comma, then the city (postal code optional).
const ADDRESS_PATTERN = /^(?=[^,]*\p{L})[^,]*(?:\d|\bbb\b)[^,]*(?:,[^,]*)*,\s*(?:\d{4,6}\s*)?\p{L}[^,]*$/iu;
const ADDRESS_ERROR = "Adresa mora imati ulicu i broj, pa grad, npr. Temerinska 44, Novi Sad.";

// "2027-01-15" is a real calendar date (so "2027-02-30" is refused).
function isRealDate(text) {
  return typeof text === "string" && /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text;
}

// Checks name, e-mail and phone. Returns { error } (in Serbian) or { name, email, phone } (cleaned).
function validateContact(rawName, rawEmail, rawPhone) {
  const name = cleanText(rawName, MAX_LENGTH.name);
  const email = cleanText(rawEmail, MAX_LENGTH.email);
  const phone = cleanText(rawPhone, MAX_LENGTH.phone);

  if (!NAME_PATTERN.test(name)) return { error: "Upišite ime i prezime." };
  if (!EMAIL_PATTERN.test(email)) return { error: "Upišite ispravan email." };
  if (!PHONE_PATTERN.test(phone.replace(/[\s\-\/()]/g, ""))) {
    return { error: "Broj mora počinjati sa 06 ili +381 6 (npr. 064 123 4567)." };
  }
  return { name, email, phone };
}

// Checks a message from the contact form. Returns { error } or { name, email, message } (cleaned).
function validateMessage(rawName, rawEmail, rawMessage) {
  const name = cleanText(rawName, MAX_LENGTH.name);
  const email = cleanText(rawEmail, MAX_LENGTH.email);
  const message = cleanText(rawMessage, MAX_LENGTH.message);

  if (!NAME_PATTERN.test(name)) return { error: "Upišite ime i prezime." };
  if (!EMAIL_PATTERN.test(email)) return { error: "Upišite ispravan email." };
  if (!message) return { error: "Upišite poruku." };
  return { name, email, message };
}

module.exports = { ADDRESS_PATTERN, ADDRESS_ERROR, cleanText, isRealDate, EMAIL_PATTERN, validateContact, validateMessage };
