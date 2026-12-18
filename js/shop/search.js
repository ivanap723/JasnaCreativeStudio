// Search page (?q=term): lists everything the search in js/shared/site-search.js finds (pages, workshops, products).
function esc(text) {
  return escapeSearchText(text);
}

async function runSearch() {
  const query = (new URLSearchParams(location.search).get("q") || "").trim();
  const summary = document.getElementById("search-summary");
  const list = document.getElementById("search-results");
  if (!wordsOf(query).some((word) => word.length >= MIN_WORD_LENGTH)) {
    summary.textContent = "Unesite pojam za pretragu (najmanje 2 slova).";
    return;
  }

  const found = findMatches(await loadSearchItems(), query);

  summary.textContent = found.length ? `Rezultata: ${found.length}` : "Ništa nije pronađeno.";
  list.innerHTML = found.map((item) => `
    <li><a class="card" href="${item.href}">
      <span class="search-kind">${esc(item.kind)}</span>
      <h3 class="card-title">${esc(item.title)}</h3>
    </a></li>`).join("");
}

runSearch();
