// Small helpers every page shares (loaded right after site-config.js, before everything else).

// Text typed by visitors must never be put into HTML as it is: use this for every value inside a template string.
function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Money in euros with two decimals at most (removes floating point dust such as 0.1 + 0.2).
function roundMoney(amount) {
  return Math.round(amount * 100) / 100;
}
