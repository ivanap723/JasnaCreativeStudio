// Protection for the "Obavesti me kada bude dostupno" forms (products and workshops): at most NOTIFY_LIMIT requests per visitor
// (IP address) per NOTIFY_WINDOW_MINUTES, so nobody can use the forms to flood other people's inboxes.
// Kept in memory only, so it starts from zero when the server restarts.
const NOTIFY_LIMIT = 10;
const NOTIFY_WINDOW_MINUTES = 10;
const recent = new Map();   // ip -> times of the latest requests

// Counts this request and tells whether the visitor is over the limit.
function isOverNotifyLimit(ip) {
  const now = Date.now();
  const times = (recent.get(ip) || []).filter((time) => now - time < NOTIFY_WINDOW_MINUTES * 60 * 1000);
  recent.set(ip, [...times, now]);
  return times.length >= NOTIFY_LIMIT;
}

module.exports = { isOverNotifyLimit };
