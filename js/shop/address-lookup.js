// "Pronađi adresu" for the delivery field: the buyer types an address, presses the button (or Enter)
// and picks from the matches. Data: Nominatim (free, OpenStreetMap, no key needed).
// The buyer may still type any address: OpenStreetMap does not know every house in Serbia.
// Nominatim's rules allow one search per button press, but NOT suggestions while typing. Load before order-details.js.
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const MIN_LETTERS = 3;   // do not search for shorter text

// "Zmaj Jovina 5, 21000 Novi Sad" from one Nominatim result.
function formatFoundAddress(a) {
  const street = [a.road || a.pedestrian || a.square, a.house_number].filter(Boolean).join(" ");
  const town = [a.postcode, a.city || a.town || a.village || a.suburb].filter(Boolean).join(" ");
  return [street, town].filter(Boolean).join(", ");
}

// Adds the search button and the list of matches to `field` (the label holding the text input).
function setupAddressLookup(field) {
  const input = field.querySelector("input");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button";
  button.textContent = "Pronađi adresu";
  const results = document.createElement("div");
  results.className = "address-results";
  results.setAttribute("aria-live", "polite");
  input.after(button, results);

  async function search() {
    const query = input.value.trim();
    if (query.length < MIN_LETTERS) return;
    results.textContent = "Tražim...";
    try {
      const url = `${NOMINATIM_URL}?${new URLSearchParams({
        q: query, format: "json", addressdetails: "1", limit: "6", countrycodes: "rs", "accept-language": "sr-Latn",
      })}`;
      const found = await (await fetch(url)).json();
      const addresses = [...new Set(found.map((f) => formatFoundAddress(f.address)).filter(Boolean))];
      if (!addresses.length) {
        results.textContent = "Adresa nije pronađena. Možete je upisati ručno.";
        return;
      }
      results.replaceChildren(...addresses.map((address) => {
        const choice = document.createElement("button");
        choice.type = "button";
        choice.className = "address-choice";
        choice.textContent = address;
        choice.addEventListener("click", () => { input.value = address; input.dispatchEvent(new Event("input")); results.replaceChildren(); });
        return choice;
      }));
    } catch {
      results.textContent = "Pretraga nije dostupna. Upišite adresu ručno.";
    }
  }

  button.addEventListener("click", search);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); search(); }   // Enter searches instead of sending the order
  });
}
