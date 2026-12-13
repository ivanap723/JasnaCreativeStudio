// Search page (?q=term): looks through the whole site - fixed pages, workshops and products - and lists links.
// To make a new page searchable, add one line to PAGES.
const PAGES = [
  { kind: "Stranica", title: "Početna", href: "/pages/index.html", text: "cveće aranžmani dekoracija studio" },
  { kind: "Stranica", title: "Galerija", href: "/pages/site/gallery.html", text: "fotografije venčanja buketi novogodišnja uskršnja dekoracija poslovnog prostora" },
  { kind: "Stranica", title: "Proizvodi", href: "/pages/shop/products.html", text: "proizvodi prodavnica kupovina" },
  { kind: "Usluga", title: "Konsultacije o dekoru poslovnog prostora", href: "/pages/site/service-decor-consulting.html", text: "usluge usluga konsultacije dekor poslovni prostor kancelarije" },
  { kind: "Stranica", title: "Radionice", href: "/pages/site/workshops.html", text: "radionice radionica kurs" },
  { kind: "Stranica", title: "Kontakt", href: "/pages/site/contact.html", text: "kontakt poruka upit telefon e-mail adresa" },
  { kind: "Stranica", title: "Korpa", href: "/pages/shop/cart.html", text: "korpa porudžbina plaćanje" },
];

function esc(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

async function loadJson(url) {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() : [];
  } catch {
    return [];   // server not reachable: search the fixed pages only
  }
}

const MIN_WORD_LENGTH = 2;   // one-letter words are ignored

// Lower-case words of a text (letters and digits only, any alphabet).
function wordsOf(text) {
  return String(text ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

async function runSearch() {
  const query = (new URLSearchParams(location.search).get("q") || "").trim();
  const queryWords = wordsOf(query).filter((word) => word.length >= MIN_WORD_LENGTH);
  const summary = document.getElementById("search-summary");
  const list = document.getElementById("search-results");
  if (!queryWords.length) {
    summary.textContent = "Unesite pojam za pretragu (najmanje 2 slova).";
    return;
  }

  const [products, workshops] = await Promise.all([loadJson("/api/products"), loadJson("/api/workshops")]);
  const all = [
    ...PAGES,
    ...workshops.map((w) => ({ kind: "Radionica", title: w.title, href: "/pages/site/workshop-signup.html", text: "radionica" })),
    ...products.map((p) => ({ kind: "Proizvod", title: p.name, href: `/pages/shop/products.html?q=${encodeURIComponent(p.name)}`, text: p.description })),
  ];
  // An item matches when every searched word is a whole word in its title, text or kind.
  const found = all.filter((item) => {
    const words = new Set(wordsOf(`${item.title} ${item.text} ${item.kind}`));
    return queryWords.every((word) => words.has(word));
  });

  summary.textContent = found.length ? `Rezultata: ${found.length}` : "Ništa nije pronađeno.";
  list.innerHTML = found.map((item) => `
    <li><a class="card" href="${item.href}">
      <span class="search-kind">${esc(item.kind)}</span>
      <h3 class="card-title">${esc(item.title)}</h3>
    </a></li>`).join("");
}

runSearch();
