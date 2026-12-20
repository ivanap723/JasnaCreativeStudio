// The page of one service (site/service.html?usluga=<id>): title, text and pictures come from GET /api/services/<id>
// (they are edited on the admin page "Usluge"). In the text a blank line starts a new paragraph and a line starting with "# " is a heading.
function addParagraphs(parent, text) {
  text.split(/\n\s*\n/).filter((part) => part.trim()).forEach((part) => {
    const paragraph = document.createElement("p");
    paragraph.style.whiteSpace = "pre-line";
    paragraph.textContent = part.trim();
    parent.append(paragraph);
  });
}

function showDetails(details) {
  const box = document.getElementById("service-details");
  let section = null;   // the current "# heading" block
  details.split(/\n\s*\n/).filter((part) => part.trim()).forEach((part) => {
    const lines = part.trim().split("\n");
    if (lines[0].startsWith("# ")) {
      section = document.createElement("section");
      section.className = "info-section";
      const heading = document.createElement("h3");
      heading.textContent = lines[0].slice(2).trim();
      section.append(heading);
      box.append(section);
      if (lines.length > 1) addParagraphs(section, lines.slice(1).join("\n"));
    } else {
      addParagraphs(section || box, part);
    }
  });
}

async function showService() {
  const title = document.getElementById("service-title");
  try {
    const id = new URLSearchParams(location.search).get("usluga");
    const response = await fetch(`/api/services/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error();
    const service = await response.json();
    document.title = `${service.title} | Jasna Flower Studio`;
    title.textContent = service.title;
    showDetails(service.details || "");
    const photos = document.getElementById("service-photos");
    photos.dataset.urls = JSON.stringify(service.photos);
    photos.dataset.alt = `${service.title}, slika`;
    photos.dataset.lanes = "2";
    document.getElementById("service-pictures").hidden = service.photos.length === 0;
    setupPhotoColumns(photos);   // js/shared/photo-columns.js
  } catch {
    title.textContent = "Usluga nije pronađena.";
  }
}
showService();
