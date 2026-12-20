// Site search shared by the menu search box (suggestions while typing) and the search page.
// A searched word matches a word that STARTS with it ("ike" finds "ikebana"); letters are compared without
// accents (č = c). Words shorter than MIN_WORD_LENGTH are ignored, so one letter never lists everything.
// To make a new page searchable, add one line to PAGES.
const PAGES = [
  { kind: "Stranica", title: "Početna", href: "/pages/index.html", text: "cveće aranžmani dekoracija studio" },
  { kind: "Stranica", title: "Galerija", href: "/pages/site/gallery.html", text: "fotografije venčanja buketi novogodišnja uskršnja dekoracija poslovnog prostora" },
  { kind: "Stranica", title: "Proizvodi", href: "/pages/shop/products.html", text: "proizvodi prodavnica kupovina" },
  { kind: "Usluga", title: "Konsultacije o dekoru poslovnog prostora", href: "/pages/site/services.html", text: "usluge usluga konsultacije dekor poslovni prostor kancelarije" },
  { kind: "Stranica", title: "Radionice", href: "/pages/site/workshops.html", text: "radionice radionica kurs" },
  { kind: "Stranica", title: "Kontakt", href: "/pages/site/contact.html", text: "kontakt poruka upit telefon e-mail adresa" },
  { kind: "Stranica", title: "Korpa", href: "/pages/shop/cart.html", text: "korpa porudžbina plaćanje" },
];
const MIN_WORD_LENGTH = 2;
const MAX_SUGGESTIONS = 6;

// Lower-case words of a text without accents (letters and digits only, any alphabet).
function wordsOf(text) {
  return String(text ?? "").toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

async function loadJson(url) {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() : [];
  } catch {
    return [];   // server not reachable: search the fixed pages only
  }
}

let searchItemsPromise = null;   // loaded once per page
function loadSearchItems() {
  searchItemsPromise ??= Promise.all([loadJson("/api/products"), loadJson("/api/workshops")]).then(([products, workshops]) => [
    ...PAGES,
    ...workshops.map((w) => ({ kind: "Radionica", title: w.title, href: `/pages/site/workshop-signup.html${w.custom ? `?radionica=${encodeURIComponent(w.id)}` : ""}`, text: "radionica" })),
    ...products.map((p) => ({ kind: "Proizvod", title: p.name, href: `/pages/shop/products.html?q=${encodeURIComponent(p.name)}`, text: p.dimensions + " " + p.description })),
  ]);
  return searchItemsPromise;
}

// Items where every searched word is the beginning of a word in the title, text or kind; title matches first.
function findMatches(items, query) {
  const queryWords = wordsOf(query).filter((word) => word.length >= MIN_WORD_LENGTH);
  if (!queryWords.length) return [];
  const matches = (words, word) => words.some((w) => w.startsWith(word));
  return items
    .map((item) => {
      const titleWords = wordsOf(item.title);
      const allWords = [...titleWords, ...wordsOf(`${item.text} ${item.kind}`)];
      if (!queryWords.every((word) => matches(allWords, word))) return null;
      return { item, inTitle: queryWords.every((word) => matches(titleWords, word)) };
    })
    .filter(Boolean)
    .sort((a, b) => b.inTitle - a.inTitle)
    .map((entry) => entry.item);
}

function escapeSearchText(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Suggestions under the menu search box: shown while typing, arrow keys + Enter choose one, Esc closes.
function setUpSuggestions() {
  const form = document.querySelector(".search-form");
  const input = form && form.querySelector("input");
  if (!input) return;
  const box = document.createElement("ul");
  box.className = "search-suggestions";
  box.id = "search-suggestions";
  box.setAttribute("role", "listbox");
  box.hidden = true;
  form.appendChild(box);
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-controls", box.id);
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("autocomplete", "off");
  let active = -1;

  const close = () => { box.hidden = true; active = -1; input.setAttribute("aria-expanded", "false"); };
  const highlight = (index) => {
    const options = [...box.children];
    active = options.length ? (index + options.length) % options.length : -1;
    options.forEach((option, i) => option.setAttribute("aria-selected", String(i === active)));
  };

  async function update() {
    const query = input.value;
    const found = findMatches(await loadSearchItems(), query);
    if (query !== input.value) return;   // typed on meanwhile: a newer update is coming
    const shown = found.slice(0, MAX_SUGGESTIONS);
    if (!shown.length) { close(); return; }
    box.innerHTML = shown.map((item) => `
      <li role="option" aria-selected="false"><a href="${escapeSearchText(item.href)}" tabindex="-1">
        <span class="search-suggestion-kind">${escapeSearchText(item.kind)}</span> ${escapeSearchText(item.title)}
      </a></li>`).join("");
    box.hidden = false;
    active = -1;
    input.setAttribute("aria-expanded", "true");
  }

  input.addEventListener("input", update);
  input.addEventListener("focus", () => { if (input.value) update(); });
  input.addEventListener("keydown", (e) => {
    if (box.hidden) return;
    if (e.key === "ArrowDown") { e.preventDefault(); highlight(active + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); highlight(active - 1); }
    else if (e.key === "Escape") close();
    else if (e.key === "Enter" && active >= 0) { e.preventDefault(); box.children[active].querySelector("a").click(); }
  });
  document.addEventListener("click", (e) => { if (!form.contains(e.target)) close(); });
}

setUpSuggestions();
