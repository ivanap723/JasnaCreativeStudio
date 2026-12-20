// Shared by the admin pages: safe text, server calls, and the little admin navigation.
// The browser sends the admin login automatically (the server asked for it when the page opened).

// Text typed by buyers must never be put into HTML as it is.
function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// The server stores times in UTC ("2026-11-27 07:53:49"); show them in Serbian time.
function formatUtcTime(utcText) {
  return new Date(utcText.replace(" ", "T") + "Z").toLocaleString("sr-Latn-RS", { timeZone: "Europe/Belgrade" });
}

// Calls the server and returns its JSON. Throws an Error with the server's message when it refuses.
async function adminRequest(url, method = "GET", body) {
  const response = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Greška (${response.status})`);
  return data;
}

// Admin pages show their messages in <p id="admin-status"> (showMessage is in js/shared/message.js).
function showAdminMessage(text, kind) {
  showMessage(text, kind, "admin-status");
}

// Draws the tabs on the left of every admin page and marks the current one. The rest of the page goes
// into a column beside them (the tabs sit above the content on phones).
function renderAdminNav() {
  const here = location.pathname.split("/").pop();
  document.getElementById("admin-nav").innerHTML = [
    ["admin-orders.html", "Porudžbine"],
    ["admin-workshops.html", "Radionice"],
    ["admin-products.html", "Proizvodi"],
    ["admin-services.html", "Usluge"],
    ["admin-gallery.html", "Galerija"],
    ["admin-analytics.html", "Analiza podataka"],
    ["admin-emails.html", "E-mailovi porudžbina"],
    ["admin-workshop-emails.html", "E-mailovi radionica"],
    ["admin-inquiry-emails.html", "E-mailovi upita"],
  ]
    .map(([href, label]) => `<a class="admin-tab" href="${href}"${href === here ? ' aria-current="page"' : ""}>${label}</a>`)
    .join("");

  const nav = document.getElementById("admin-nav");
  const content = document.createElement("div");
  content.className = "admin-content";
  while (nav.nextSibling) content.appendChild(nav.nextSibling);
  nav.parentElement.appendChild(content);
  nav.parentElement.classList.add("admin-layout");
}
renderAdminNav();

const MAX_PHOTO_SIZE = 1200;   // longest side in pixels; bigger photos are shrunk before they are uploaded
// Shrinks a photo to a JPEG (the phone's original can be several MB) and returns it as a Blob.
async function photoToJpeg(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_PHOTO_SIZE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error())), "image/jpeg", 0.85));
}
